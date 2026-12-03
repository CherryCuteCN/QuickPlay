import { randomBytes } from 'node:crypto'
import { FRAME_PLUGIN_API_VERSION, isExtensionSurface, isPluginId, parsePluginUiMessage, type ExtensionSurface, type PluginUiStatus } from '@quickplay/plugins'
import { parseEffect, servePublicFetch, type ActivePlugin, type FramePluginManifest, type PluginStore } from '@quickplay/plugins/host'
import { BrowserWindow, ipcMain, session, webContents, WebContentsView, type IpcMainEvent, type IpcMainInvokeEvent, type Session, type WebContents } from 'electron'
import { handleDesktopRequest, onDesktopMessage } from '../host/ipc.js'
import { pluginPreloadPath } from '../host/paths.js'
import { APP_SCHEME } from '../host/url.js'
import {
  PLUGIN_UI_BOUNDS, PLUGIN_UI_CLOSE, PLUGIN_UI_CONTEXT_ARGUMENT, PLUGIN_UI_INVOKE, PLUGIN_UI_OPEN,
  PLUGIN_UI_PULSE, PLUGIN_UI_RESIZE, PLUGIN_UI_STATUS,
} from './contract.js'
import { applyExtensionEffect, isExtensionSurfaceUrl, isOnExtensionSurface } from './extensions.js'
import { pluginFrameHtml } from './frame-document.js'
import { isDedicatedPluginProcess, PLUGIN_UI_ORIGIN, pluginUiCsp, pluginUiRequestAllowed, pluginUiResource } from './frame-policy.js'
import { watchPluginHealth } from './frame-watchdog.js'
import { physicalPluginBounds } from './frame-bounds.js'

interface MountedPlugin {
  token: string
  url: string
  window: BrowserWindow
  owner: WebContents
  view: WebContentsView
  guest: WebContents
  partition: Session
  active: ActivePlugin<FramePluginManifest>
  surface: ExtensionSurface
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
const watchedOwners = new WeakSet<WebContents>()

function dedicated(current: MountedPlugin): boolean {
  const { guest, owner } = current
  if (guest.isDestroyed() || owner.isDestroyed())
    return false
  const otherPids = webContents.getAllWebContents()
    .filter(contents => contents !== guest && !contents.isDestroyed())
    .map(contents => contents.getOSProcessId())
  return isDedicatedPluginProcess(guest.getOSProcessId(), owner.getOSProcessId(), otherPids)
}

function notify(current: MountedPlugin, status: PluginUiStatus): void {
  if (!current.owner.isDestroyed())
    current.owner.send(PLUGIN_UI_STATUS, status)
}

function close(current: MountedPlugin, failed = false, kill = false): void {
  if (!mounted.delete(current.token))
    return
  byGuest.delete(current.guest)
  bySession.delete(current.partition)
  current.active.signal.removeEventListener('abort', current.dispose)
  current.watchdog.stop()
  current.access.abort()
  if (!current.window.isDestroyed())
    current.window.contentView.removeChildView(current.view)
  if (!current.guest.isDestroyed()) {
    if (kill && dedicated(current))
      current.guest.forcefullyCrashRenderer()
    current.guest.close({ waitForBeforeUnload: false })
  }
  notify(current, { kind: 'closed', token: current.token, failed })
}

function watchOwner(owner: WebContents): void {
  if (watchedOwners.has(owner))
    return
  watchedOwners.add(owner)
  const closeOwned = () => {
    for (const current of mounted.values()) {
      if (current.owner === owner)
        close(current)
    }
  }
  const onNavigate = () => {
    for (const current of mounted.values()) {
      if (current.owner === owner && !isExtensionSurfaceUrl(owner.getURL(), current.surface))
        close(current)
    }
  }
  owner.once('destroyed', closeOwned)
  owner.on('render-process-gone', closeOwned)
  owner.on('did-navigate', onNavigate)
  owner.on('did-navigate-in-page', onNavigate)
}

function mountByToken(token: unknown): MountedPlugin | undefined {
  return typeof token === 'string' && token.length === 48 ? mounted.get(token) : undefined
}

function guestMount(event: IpcMainEvent | IpcMainInvokeEvent): MountedPlugin | undefined {
  const current = byGuest.get(event.sender)
  const source = event.senderFrame
  if (!current || !source || source.detached || source !== event.sender.mainFrame || source.url.split('#')[0] !== current.url
    || current.access.signal.aborted || !dedicated(current) || !isExtensionSurfaceUrl(current.owner.getURL(), current.surface))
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

function open(window: BrowserWindow, active: ActivePlugin<FramePluginManifest>, surface: ExtensionSurface): string {
  const partition = session.fromPartition(`quickplay-plugin:${active.manifest.id}`, { cache: false })
  const previous = bySession.get(partition)
  if (previous)
    close(previous)
  configureSession(partition)

  const options = JSON.stringify({ surface, permissions: active.manifest.capabilities.extension.permissions })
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
    owner: window.webContents,
    view,
    guest,
    partition,
    active,
    surface,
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
  watchOwner(current.owner)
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
  return token
}

export function installPluginUi(store: () => Pick<PluginStore, 'active'>): void {
  handleDesktopRequest(PLUGIN_UI_OPEN, (event, id: unknown, surface: unknown): string | null => {
    if (!isPluginId(id) || !isExtensionSurface(surface) || !isOnExtensionSurface(event, surface))
      return null
    const active = store().active(id)
    const window = BrowserWindow.fromWebContents(event.sender)
    if (active?.manifest.apiVersion !== FRAME_PLUGIN_API_VERSION || !window)
      return null
    return open(window, { manifest: active.manifest, signal: active.signal }, surface)
  })

  onDesktopMessage(PLUGIN_UI_BOUNDS, (event, token: unknown, raw: unknown) => {
    const current = mountByToken(token)
    if (!current || current.owner !== event.sender || !isExtensionSurfaceUrl(event.sender.getURL(), current.surface))
      return
    const { width, height } = current.window.getContentBounds()
    const bounds = physicalPluginBounds(raw, current.owner.getZoomFactor(), width, height)
    if (bounds) {
      current.view.setBounds(bounds)
      if (!current.started) {
        current.started = true
        void current.guest.loadURL(current.url).catch(() => close(current, true))
      }
    }
    current.view.setVisible(bounds !== null)
  })

  handleDesktopRequest(PLUGIN_UI_CLOSE, (event, token: unknown) => {
    const current = mountByToken(token)
    if (current?.owner === event.sender)
      close(current)
  })

  ipcMain.on(PLUGIN_UI_PULSE, (event) => guestMount(event)?.watchdog.pulse())
  ipcMain.on(PLUGIN_UI_RESIZE, (event, height: unknown) => {
    const current = guestMount(event)
    const now = performance.now()
    if (!current || now - current.lastResize < 30)
      return
    const message = parsePluginUiMessage({ type: 'resize', height })
    if (message?.type === 'resize') {
      current.lastResize = now
      notify(current, { kind: 'resize', token: current.token, height: message.height })
    }
  })
  ipcMain.handle(PLUGIN_UI_INVOKE, (event, raw: unknown): boolean => {
    const current = guestMount(event)
    if (!current)
      return false
    const time = Math.floor(performance.now() / 1000)
    if (current.lastTick !== time) {
      current.calls = 0
      current.lastTick = time
    }
    if (++current.calls > 8)
      return false
    const effect = parseEffect(raw, current.active.manifest.capabilities.extension.permissions)
    return effect ? applyExtensionEffect(effect) : false
  })
}
