import { randomBytes } from 'node:crypto'
import { FRAME_PLUGIN_API_VERSION, isExtensionSurface, isPluginId, parsePluginUiMessage, parsePluginUiRequest, type ExtensionSurface, type PluginUiResults, type PluginUiStatus } from '@quickplay/plugins'
import { parseEffect, servePublicFetch, type ActivePlugin, type FramePluginManifest, type PluginStore } from '@quickplay/plugins/host'
import { app, BrowserWindow, ipcMain, nativeTheme, session, webContents, WebContentsView, type IpcMainEvent, type IpcMainInvokeEvent, type Session, type WebContents } from 'electron'
import { handleDesktopRequest, onDesktopMessage } from '../host/ipc.js'
import { pluginPreloadPath } from '../host/paths.js'
import { APP_SCHEME } from '../host/url.js'
import { mediaSnapshot } from '../media/main.js'
import { showWindow, trackRegularWindow } from '../windows/registry.js'
import {
  PLUGIN_UI_BOUNDS, PLUGIN_UI_CLOSE, PLUGIN_UI_CONTEXT_ARGUMENT, PLUGIN_UI_INVOKE, PLUGIN_UI_OPEN,
  PLUGIN_UI_PULSE, PLUGIN_UI_REQUEST, PLUGIN_UI_RESIZE, PLUGIN_UI_STATUS, PLUGIN_WINDOW_OPEN,
} from './contract.js'
import { applyExtensionEffect, isExtensionSurfaceUrl, isOnExtensionSurface } from './extensions.js'
import { pluginFrameHtml } from './frame-document.js'
import { isDedicatedPluginProcess, PLUGIN_UI_ORIGIN, pluginUiCsp, pluginUiRequestAllowed, pluginUiResource } from './frame-policy.js'
import { watchPluginHealth } from './frame-watchdog.js'
import { physicalPluginBounds } from './frame-bounds.js'

type PluginTarget =
  | { owner: WebContents, surface: ExtensionSurface }
  | { owner: null, surface: 'window' }

interface MountedPlugin {
  token: string
  url: string
  window: BrowserWindow
  target: PluginTarget
  view: WebContentsView
  guest: WebContents
  partition: Session
  active: ActivePlugin<FramePluginManifest>
  started: boolean
  dispose: () => void
  access: AbortController
  watchdog: ReturnType<typeof watchPluginHealth>
  fetches: number
  calls: number
  lastTick: number
  lastResize: number
}

const mounted = new Map<string, MountedPlugin>()
const byGuest = new Map<WebContents, MountedPlugin>()
const bySession = new Map<Session, MountedPlugin>()
const configuredSessions = new WeakSet<Session>()
const watchedOwners = new WeakSet<BrowserWindow>()
const standaloneWindows = new Map<string, MountedPlugin>()
const windowLimit = 8

function dedicated(current: MountedPlugin): boolean {
  const { guest, target: { owner } } = current
  if (guest.isDestroyed() || owner?.isDestroyed())
    return false
  const otherPids = webContents.getAllWebContents()
    .filter(contents => contents !== guest && !contents.isDestroyed())
    .map(contents => contents.getOSProcessId())
  return isDedicatedPluginProcess(guest.getOSProcessId(), owner?.getOSProcessId() ?? null, otherPids)
}

function notify(current: MountedPlugin, status: PluginUiStatus): void {
  const { owner } = current.target
  if (owner && !owner.isDestroyed())
    owner.send(PLUGIN_UI_STATUS, status)
}

function close(current: MountedPlugin, failed = false, kill = false): void {
  if (!mounted.delete(current.token))
    return
  byGuest.delete(current.guest)
  bySession.delete(current.partition)
  current.active.signal.removeEventListener('abort', current.dispose)
  current.watchdog.stop()
  current.access.abort()
  if (!current.target.owner)
    standaloneWindows.delete(current.active.manifest.id)
  if (!current.window.isDestroyed())
    current.window.contentView.removeChildView(current.view)
  if (!current.guest.isDestroyed()) {
    if (kill && dedicated(current))
      current.guest.forcefullyCrashRenderer()
    current.guest.close({ waitForBeforeUnload: false })
  }
  if (!current.target.owner && !current.window.isDestroyed())
    current.window.destroy()
  notify(current, { kind: 'closed', token: current.token, failed })
}

function watchOwner(window: BrowserWindow, owner: WebContents): void {
  if (watchedOwners.has(window))
    return
  watchedOwners.add(window)
  const closeOwned = () => {
    for (const current of mounted.values()) {
      if (current.target.owner === owner)
        close(current)
    }
  }
  const onNavigate = () => {
    for (const current of mounted.values()) {
      const target = current.target
      if (target.owner === owner && !isExtensionSurfaceUrl(owner.getURL(), target.surface))
        close(current)
    }
  }
  window.on('hide', closeOwned)
  window.on('minimize', closeOwned)
  owner.once('destroyed', closeOwned)
  owner.on('render-process-gone', closeOwned)
  owner.on('did-navigate', closeOwned)
  owner.on('did-navigate-in-page', onNavigate)
}

function onMountedSurface(current: MountedPlugin): boolean {
  const { owner, surface } = current.target
  return !owner || (!owner.isDestroyed() && isExtensionSurfaceUrl(owner.getURL(), surface))
}

function mountByToken(token: unknown): MountedPlugin | undefined {
  return typeof token === 'string' && token.length === 48 ? mounted.get(token) : undefined
}

function guestMount(event: IpcMainEvent | IpcMainInvokeEvent): MountedPlugin | undefined {
  const current = byGuest.get(event.sender)
  const source = event.senderFrame
  if (!current || !source || source.detached || source !== event.sender.mainFrame || source.url.split('#')[0] !== current.url
    || current.access.signal.aborted || !dedicated(current) || !onMountedSurface(current))
    return undefined
  return current
}

function configureSession(partition: Session): void {
  if (configuredSessions.has(partition))
    return
  configuredSessions.add(partition)
  partition.setPermissionCheckHandler(() => false)
  partition.setPermissionRequestHandler((_contents, _permission, reply) => reply(false))
  partition.setDevicePermissionHandler(() => false)
  partition.on('will-download', event => event.preventDefault())
  partition.webRequest.onBeforeRequest((details, reply) => {
    const current = bySession.get(partition)
    const sender = details.webContentsId ?? details.webContents?.id
    const ownRequest = current && (sender === current.guest.id
      || (sender === undefined && (details.url.startsWith('blob:') || details.url.startsWith('data:'))))
    const allowed = ownRequest && pluginUiRequestAllowed(details.url, details.frame?.url ?? '', details.resourceType, current.token)
    reply({ cancel: !allowed })
  })
  partition.protocol.handle(APP_SCHEME, request => {
    const current = bySession.get(partition)
    return current ? servePluginUi(request, current) : new Response(null, { status: 404 })
  })
}

async function fetchFromPlugin(request: Request, current: MountedPlugin): Promise<Response> {
  if (current.fetches >= 4)
    return new Response(null, { status: 429, headers: {
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
      'x-quickplay-fetch-error': '1',
      'access-control-expose-headers': 'x-quickplay-fetch-error',
    } })
  current.fetches += 1
  try {
    return await servePublicFetch(request, current.access.signal)
  }
  finally {
    current.fetches -= 1
  }
}

function servePluginUi(request: Request & { initiatorOrigin?: string }, current: MountedPlugin): Response | Promise<Response> {
  const resource = pluginUiResource(request.url)
  if (!resource || resource.token !== current.token || current.access.signal.aborted)
    return new Response(null, { status: 404 })

  const { manifest } = current.active
  const network = manifest.capabilities.extension.network === true
  if (resource.asset === 'fetch') {
    if (!network || request.initiatorOrigin !== 'null' || !dedicated(current))
      return new Response(null, { status: 403 })
    return fetchFromPlugin(request, current)
  }
  if (request.method !== 'GET')
    return new Response(null, { status: 405 })

  const headers = new Headers({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  if (resource.asset === 'entry.js') {
    if (!dedicated(current)) {
      close(current, true)
      return new Response(null, { status: 403 })
    }
    headers.set('content-type', 'text/javascript; charset=utf-8')
    return new Response(manifest.entry, { headers })
  }
  if (resource.asset === 'style.css') {
    headers.set('content-type', 'text/css; charset=utf-8')
    return new Response(manifest.styles ?? '', { headers })
  }

  const nonce = randomBytes(18).toString('base64')
  headers.set('content-type', 'text/html; charset=utf-8')
  headers.set('content-security-policy', pluginUiCsp(nonce, network))
  headers.set('permissions-policy', [
    'camera=()', 'microphone=()', 'geolocation=()', 'display-capture=()', 'clipboard-read=()',
    'clipboard-write=()', 'usb=()', 'serial=()', 'hid=()', 'bluetooth=()', 'local-fonts=()',
  ].join(', '))
  headers.set('referrer-policy', 'no-referrer')
  return new Response(pluginFrameHtml(nonce, network, Boolean(manifest.styles)), { headers })
}

function mount(window: BrowserWindow, active: ActivePlugin<FramePluginManifest>, target: PluginTarget): MountedPlugin {
  const partition = session.fromPartition(`quickplay-plugin:${active.manifest.id}:${target.owner ? 'panel' : 'window'}`, { cache: false })
  const previous = bySession.get(partition)
  if (previous)
    close(previous)
  configureSession(partition)

  const options = JSON.stringify({ surface: target.surface, permissions: active.manifest.capabilities.extension.permissions })
  const view = new WebContentsView({
    webPreferences: {
      session: partition,
      preload: pluginPreloadPath(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      nodeIntegrationInWorker: false,
      webviewTag: false,
      webSecurity: true,
      navigateOnDragDrop: false,
      backgroundThrottling: false,
      additionalArguments: [`${PLUGIN_UI_CONTEXT_ARGUMENT}${options}`],
    },
  })
  const token = randomBytes(24).toString('hex')
  const guest = view.webContents
  const current: MountedPlugin = {
    token,
    url: `${PLUGIN_UI_ORIGIN}/${token}/`,
    window,
    target,
    view,
    guest,
    partition,
    active,
    started: false,
    access: new AbortController(),
    dispose: () => close(current),
    watchdog: watchPluginHealth(() => close(current, true, true)),
    fetches: 0,
    calls: 0,
    lastTick: 0,
    lastResize: -Infinity,
  }
  mounted.set(token, current)
  byGuest.set(guest, current)
  bySession.set(partition, current)
  if (target.owner)
    watchOwner(window, target.owner)
  active.signal.addEventListener('abort', current.dispose, { once: true })
  guest.setWindowOpenHandler(() => ({ action: 'deny' }))
  guest.on('will-frame-navigate', event => event.preventDefault())
  guest.on('will-redirect', event => event.preventDefault())
  guest.on('will-attach-webview', event => event.preventDefault())
  guest.once('destroyed', () => close(current, true))
  guest.once('render-process-gone', () => close(current, true))
  guest.on('unresponsive', () => close(current, true, true))
  view.setVisible(false)
  window.contentView.addChildView(view)
  return current
}

function start(current: MountedPlugin): Promise<boolean> {
  current.started = true
  return current.guest.loadURL(current.url).then(() => !current.access.signal.aborted, () => {
    close(current, true)
    return false
  })
}

function openWindow(active: ActivePlugin<FramePluginManifest>): boolean {
  const { manifest } = active
  if (active.signal.aborted || !manifest.capabilities.extension.permissions.includes('window.open'))
    return false
  const existing = standaloneWindows.get(manifest.id)
  if (existing) {
    if (existing.window.isVisible() || existing.window.isMinimized())
      showWindow(existing.window)
    return true
  }
  if (standaloneWindows.size >= windowLimit)
    return false

  const window = new BrowserWindow({
    title: `QuickPlay Plugin — ${manifest.name}`,
    width: 720,
    height: 540,
    minWidth: 320,
    minHeight: 240,
    show: false,
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  try {
    const current = mount(window, active, { owner: null, surface: 'window' })
    standaloneWindows.set(manifest.id, current)
    const place = () => {
      const { width, height } = window.getContentBounds()
      current.view.setBounds({ x: 0, y: 0, width, height })
    }
    window.on('resize', place)
    window.once('closed', () => close(current))
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-frame-navigate', event => event.preventDefault())
    window.webContents.on('will-redirect', event => event.preventDefault())
    place()
    current.view.setVisible(true)
    void start(current).then((ready) => {
      if (ready && !window.isDestroyed()) {
        trackRegularWindow(window)
        showWindow(window)
      }
    })
    return true
  }
  catch {
    const current = standaloneWindows.get(manifest.id)
    if (current)
      close(current, true)
    else if (!window.isDestroyed())
      window.destroy()
    return false
  }
}

function allowGuestCall(current: MountedPlugin): boolean {
  const now = Math.floor(performance.now() / 1000)
  if (current.lastTick !== now) {
    current.calls = 0
    current.lastTick = now
  }
  return ++current.calls <= 8
}

export function installPluginUi(store: () => Pick<PluginStore, 'active' | 'data'>): void {
  handleDesktopRequest(PLUGIN_UI_OPEN, (event, id: unknown, surface: unknown): string | null => {
    if (!isPluginId(id) || !isExtensionSurface(surface) || !isOnExtensionSurface(event, surface))
      return null
    const active = store().active(id)
    const window = BrowserWindow.fromWebContents(event.sender)
    if (active?.manifest.apiVersion !== FRAME_PLUGIN_API_VERSION || !window
      || !active.manifest.capabilities.extension.surfaces.includes(surface))
      return null
    return mount(window, { manifest: active.manifest, signal: active.signal }, { owner: event.sender, surface }).token
  })

  handleDesktopRequest(PLUGIN_WINDOW_OPEN, (event, id: unknown, surface: unknown): boolean => {
    if (!isPluginId(id) || !isExtensionSurface(surface) || !isOnExtensionSurface(event, surface))
      return false
    const active = store().active(id)
    if (active?.manifest.apiVersion !== FRAME_PLUGIN_API_VERSION)
      return false
    if (surface !== 'settings.plugins' && !active.manifest.capabilities.extension.surfaces.includes(surface))
      return false
    return openWindow({ manifest: active.manifest, signal: active.signal })
  })

  onDesktopMessage(PLUGIN_UI_BOUNDS, (event, token: unknown, raw: unknown) => {
    const current = mountByToken(token)
    if (!current || current.target.owner !== event.sender || !onMountedSurface(current))
      return
    const { width, height } = current.window.getContentBounds()
    const bounds = physicalPluginBounds(raw, event.sender.getZoomFactor(), width, height)
    if (bounds) {
      current.view.setBounds(bounds)
      if (!current.started)
        void start(current)
    }
    current.view.setVisible(bounds !== null)
  })

  handleDesktopRequest(PLUGIN_UI_CLOSE, (event, token: unknown) => {
    const current = mountByToken(token)
    if (current?.target.owner === event.sender)
      close(current)
  })

  ipcMain.on(PLUGIN_UI_PULSE, (event) => guestMount(event)?.watchdog.pulse())
  ipcMain.on(PLUGIN_UI_RESIZE, (event, height: unknown) => {
    const current = guestMount(event)
    const now = performance.now()
    if (!current?.target.owner || now - current.lastResize < 30)
      return
    const message = parsePluginUiMessage({ type: 'resize', height })
    if (message?.type === 'resize') {
      current.lastResize = now
      notify(current, { kind: 'resize', token: current.token, height: message.height })
    }
  })
  ipcMain.handle(PLUGIN_UI_INVOKE, (event, raw: unknown): boolean => {
    const current = guestMount(event)
    if (!current || !allowGuestCall(current))
      return false
    const effect = parseEffect(raw, current.active.manifest.capabilities.extension.permissions)
    return effect ? applyExtensionEffect(effect) : false
  })

  ipcMain.handle(PLUGIN_UI_REQUEST, (event, raw: unknown, userActivation: unknown): PluginUiResults[keyof PluginUiResults] | null => {
    const current = guestMount(event)
    const request = parsePluginUiRequest(raw)
    if (!current || !request || !allowGuestCall(current))
      return null
    const { id, capabilities } = current.active.manifest
    const { permissions } = capabilities.extension
    switch (request.type) {
      case 'app.info':
        return { version: app.getVersion(), platform: process.platform }
      case 'appearance.read':
        return permissions.includes(request.type) ? { preference: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors } : null
      case 'playback.read': {
        if (!permissions.includes(request.type))
          return null
        const state = mediaSnapshot()
        if (!state)
          return null
        const { status, positionMs, volume, muted, mode, canNext, canPrevious, track } = state
        return {
          status, positionMs, volume, muted, mode, canNext, canPrevious,
          track: track ? { title: track.title, artist: track.artist, album: track.album, durationMs: track.durationMs } : null,
        }
      }
      case 'window.open':
        return Boolean(current.target.owner && userActivation === true && openWindow(current.active))
      case 'window.close':
        if (current.target.owner)
          return false
        setImmediate(() => close(current))
        return true
      case 'window.resize':
        if (current.target.owner)
          return false
        current.window.setContentSize(request.width, request.height)
        return true
      case 'storage.get':
      case 'storage.set':
      case 'storage.remove':
        return permissions.includes('storage') ? store().data(id, request) : null
    }
  })
}
