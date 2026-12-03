import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installPluginUi } from '../../electron/modules/plugins/frame'
import type { PluginId } from '@quickplay/plugins'
import type { FramePluginManifest } from '@quickplay/plugins/host'
import {
  PLUGIN_UI_BOUNDS, PLUGIN_UI_CLOSE, PLUGIN_UI_INVOKE, PLUGIN_UI_OPEN, PLUGIN_UI_PULSE, PLUGIN_UI_STATUS,
} from '../../electron/modules/plugins/contract'

type Handler = (...args: any[]) => any
type HandlerMap = Map<string, Handler>

interface Guest {
  id: number
  pid: number
  mainFrame: { url: string, detached: boolean }
  session: Partition
  emit: (name: string, event?: unknown) => void
  loadURL: ReturnType<typeof vi.fn>
  forcefullyCrashRenderer: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
  setWindowOpenHandler: ReturnType<typeof vi.fn<(handler: () => { action: string }) => void>>
}

interface Partition {
  request: Handler
  beforeRequest: Handler
  setPermissionCheckHandler: ReturnType<typeof vi.fn>
}

const fake = vi.hoisted(() => ({
  views: [] as Array<{ webContents: Guest, setBounds: ReturnType<typeof vi.fn>, setVisible: ReturnType<typeof vi.fn> }>,
  requests: new Map() as HandlerMap,
  messages: new Map() as HandlerMap,
  guestRequests: new Map() as HandlerMap,
  guestMessages: new Map() as HandlerMap,
  applied: vi.fn(() => true),
  sent: vi.fn(),
  signal: undefined as AbortSignal | undefined,
  owner: undefined as Guest | undefined,
}))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  let ids = 1
  const sessions = new Map()
  class Contents extends EventEmitter {
    id = ids++
    pid = 100 + this.id
    mainFrame = { url: '', detached: false }
    destroyed = false
    session: Partition
    close = vi.fn(() => { this.destroyed = true; this.emit('destroyed') })
    forcefullyCrashRenderer = vi.fn()
    setWindowOpenHandler = vi.fn()
    send = fake.sent
    getURL = () => this.mainFrame.url
    isDestroyed = () => this.destroyed
    getOSProcessId = () => this.pid
    getZoomFactor = () => 1
    loadURL = vi.fn(async (url: string) => { this.mainFrame.url = url })

    constructor(partition: Partition) {
      super()
      this.session = partition
    }
  }

  function fromPartition(name: string): Partition {
    const previous = sessions.get(name)
    if (previous)
      return previous
    const partition = Object.assign(new EventEmitter(), {
      request: (() => {}) as Handler,
      beforeRequest: (() => {}) as Handler,
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn(),
      setDevicePermissionHandler: vi.fn(),
      protocol: { handle: (_scheme: string, callback: Handler) => { partition.request = callback } },
      webRequest: { onBeforeRequest: (callback: Handler) => { partition.beforeRequest = callback } },
    })
    sessions.set(name, partition)
    return partition
  }
  const owner = new Contents(fromPartition('default'))
  owner.mainFrame.url = 'app://localhost/settings/plugins'
  fake.owner = owner
  const window = {
    webContents: owner,
    getContentBounds: () => ({ width: 1000, height: 800 }),
    contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
    isDestroyed: () => false,
  }
  return {
    BrowserWindow: { fromWebContents: (sender: unknown) => sender === owner ? window : null },
    session: { fromPartition },
    webContents: { getAllWebContents: () => [owner, ...fake.views.map(view => view.webContents)] },
    ipcMain: {
      on: (channel: string, handler: Handler) => fake.guestMessages.set(channel, handler),
      handle: (channel: string, handler: Handler) => fake.guestRequests.set(channel, handler),
    },
    WebContentsView: class {
      webContents: Contents
      setBounds = vi.fn()
      setVisible = vi.fn()
      constructor(options: { webPreferences: { session: Partition } }) {
        this.webContents = new Contents(options.webPreferences.session)
        fake.views.push(this)
      }
    },
  }
})

vi.mock('../../electron/modules/host/ipc', () => ({
  handleDesktopRequest: (channel: string, handler: Handler) => fake.requests.set(channel, handler),
  onDesktopMessage: (channel: string, handler: Handler) => fake.messages.set(channel, handler),
}))
vi.mock('../../electron/modules/host/paths', () => ({ pluginPreloadPath: () => '/test/plugin-preload.cjs' }))
vi.mock('../../electron/modules/host/url', () => ({ APP_SCHEME: 'app' }))
vi.mock('../../electron/modules/plugins/extensions', () => ({
  applyExtensionEffect: fake.applied,
  isExtensionSurfaceUrl: (url: string, surface: string) => url === `app://localhost/${surface.replace('.', '/')}`,
  isOnExtensionSurface: (event: { sender: unknown }, surface: string) => event.sender === fake.owner && surface === 'settings.plugins',
}))
vi.mock('@quickplay/plugins/host', async (importOriginal) => ({
  ...await importOriginal<typeof import('@quickplay/plugins/host')>(),
  servePublicFetch: (_request: Request, signal: AbortSignal) => {
    fake.signal = signal
    return new Promise<Response>(resolve => signal.addEventListener('abort', () => resolve(new Response(null, { status: 410 })), { once: true }))
  },
}))

const controllers = new Map<string, AbortController>()
const ids = ['plugin-native-a', 'plugin-native-b'] as const

function manifest(id: PluginId): FramePluginManifest {
  return {
    id, name: 'Native panel', apiVersion: 3, version: '1.0.0', entry: 'window.panelLoaded = true;',
    capabilities: { extension: { surfaces: ['settings.plugins'], permissions: ['appearance.theme'], network: true } },
  }
}

function event(sender = fake.owner!) {
  return { sender, senderFrame: sender.mainFrame }
}

function open(id = ids[0] as typeof ids[number]) {
  const token = fake.requests.get(PLUGIN_UI_OPEN)!(event(), id, 'settings.plugins') as string
  const view = fake.views.at(-1)!
  fake.messages.get(PLUGIN_UI_BOUNDS)!(event(), token, { x: 20, y: 100, width: 500, height: 300 })
  return { token, guest: view.webContents, view }
}

function request(guest: Guest, url: string, method = 'GET') {
  return guest.session.request(Object.assign(new Request(url, { method }), { initiatorOrigin: 'null' })) as Promise<Response> | Response
}

beforeEach(() => {
  vi.useFakeTimers()
  controllers.clear()
  fake.applied.mockClear()
  fake.sent.mockClear()
  fake.signal = undefined
  for (const id of ids)
    controllers.set(id, new AbortController())
  installPluginUi(() => ({
    active(id) {
      const signal = controllers.get(id)?.signal
      return signal && !signal.aborted ? { signal, manifest: manifest(id) } : null
    },
  }))
})

afterEach(() => {
  for (const controller of controllers.values())
    controller.abort()
  vi.useRealTimers()
})

describe('native plugin view lifecycle', () => {
  it('rejects executable content if Chromium reuses the host renderer', async () => {
    const { guest, token } = open()
    guest.pid = fake.owner!.pid
    expect((await request(guest, `${guest.mainFrame.url}entry.js`)).status).toBe(403)
    expect(guest.forcefullyCrashRenderer).not.toHaveBeenCalled()
    expect(guest.close).toHaveBeenCalledWith({ waitForBeforeUnload: false })
    expect(fake.sent).toHaveBeenCalledWith(PLUGIN_UI_STATUS, { token, kind: 'closed', failed: true })
  })

  it('binds the session, network routes and grants to the originating plugin', async () => {
    const left = open(ids[0])
    const right = open(ids[1])
    expect(left.guest.session).not.toBe(right.guest.session)
    expect(left.guest.session).not.toBe(fake.owner!.session)
    expect((await request(left.guest, `${right.guest.mainFrame.url}entry.js`)).status).toBe(404)
    expect(await (await request(left.guest, `${left.guest.mainFrame.url}entry.js`)).text()).toContain('panelLoaded')
    const check = vi.fn()
    left.guest.session.beforeRequest({
      url: `${left.guest.mainFrame.url}fetch`, frame: left.guest.mainFrame, webContentsId: right.guest.id, resourceType: 'xhr',
    }, check)
    expect(check).toHaveBeenLastCalledWith({ cancel: true })
    left.guest.session.beforeRequest({
      url: 'file:///private/doc.txt', frame: left.guest.mainFrame, webContentsId: left.guest.id, resourceType: 'xhr',
    }, check)
    expect(check).toHaveBeenLastCalledWith({ cancel: true })
    const invoke = fake.guestRequests.get(PLUGIN_UI_INVOKE)!
    const theme = { type: 'appearance.theme', value: 'dark' }
    expect(invoke(event(), theme)).toBe(false)
    expect(invoke({ ...event(left.guest), senderFrame: right.guest.mainFrame }, theme)).toBe(false)
    expect(invoke(event(left.guest), { type: 'playback.control', value: 'pause' })).toBe(false)
    expect(invoke(event(left.guest), theme)).toBe(true)
    expect(fake.applied).toHaveBeenCalledTimes(1)
  })

  it('denies navigation and popups and stops a dedicated guest after its heartbeat stalls', () => {
    const { guest, token, view } = open()
    const preventDefault = vi.fn()
    guest.emit('will-frame-navigate', { preventDefault })
    expect(preventDefault).toHaveBeenCalled()
    expect(guest.setWindowOpenHandler.mock.calls[0]![0]()).toEqual({ action: 'deny' })
    fake.guestMessages.get(PLUGIN_UI_PULSE)!(event(guest))
    vi.advanceTimersByTime(5_999)
    expect(guest.close).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(guest.forcefullyCrashRenderer).toHaveBeenCalledTimes(1)
    expect(guest.close).toHaveBeenCalledTimes(1)
    expect(view.setBounds).toHaveBeenCalledWith({ x: 20, y: 100, width: 500, height: 300 })
    expect(fake.sent).toHaveBeenCalledWith(PLUGIN_UI_STATUS, { token, kind: 'closed', failed: true })
    expect(fake.owner!.forcefullyCrashRenderer).not.toHaveBeenCalled()
  })

  it('revokes in-flight requests and rejects later use after disable or close', async () => {
    const first = open()
    const pending = request(first.guest, `${first.guest.mainFrame.url}fetch`, 'POST')
    expect(fake.signal?.aborted).toBe(false)
    controllers.get(ids[0])!.abort()
    expect(fake.signal?.aborted).toBe(true)
    expect((await pending).status).toBe(410)
    expect((await request(first.guest, `${first.guest.mainFrame.url}fetch`, 'POST')).status).toBe(404)
    expect(fake.guestRequests.get(PLUGIN_UI_INVOKE)!(event(first.guest), { type: 'appearance.theme', value: 'dark' })).toBe(false)

    const second = open(ids[1])
    fake.requests.get(PLUGIN_UI_CLOSE)!(event(), second.token)
    expect(second.guest.close).toHaveBeenCalled()
    expect((await request(second.guest, `${second.guest.mainFrame.url}entry.js`)).status).toBe(404)
  })

  it('revokes the guest immediately when the settings window switches to another page', async () => {
    const { guest } = open()
    try {
      fake.owner!.mainFrame.url = 'app://localhost/settings/appearance'
      fake.owner!.emit('did-navigate-in-page')
      expect(guest.close).toHaveBeenCalled()
      expect((await request(guest, `${guest.mainFrame.url}entry.js`)).status).toBe(404)
    }
    finally {
      fake.owner!.mainFrame.url = 'app://localhost/settings/plugins'
    }
  })

})
