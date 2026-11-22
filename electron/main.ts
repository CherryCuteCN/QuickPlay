import { app, BrowserWindow, net, protocol, shell } from 'electron'
import { existsSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const APP_SCHEME = 'app'
const APP_HOST = 'localhost'
const DEV_SERVER_URL = 'http://127.0.0.1:3000'
const moduleDir = fileURLToPath(new URL('.', import.meta.url))

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])

function unpackPath(bundledPath: string): string {
  if (!app.isPackaged)
    return bundledPath
  const unpacked = bundledPath.replace(`${sep}app.asar${sep}`, `${sep}app.asar.unpacked${sep}`)
  return existsSync(unpacked) ? unpacked : bundledPath
}

function publicDir(): string {
  return unpackPath(join(app.getAppPath(), '.output', 'public'))
}

function preloadPath(): string {
  return unpackPath(join(moduleDir, 'preload.cjs'))
}

function resolvePublicFile(pathname: string): string | null {
  const root = publicDir()
  let decoded = pathname
  try {
    decoded = decodeURIComponent(pathname)
  }
  catch {
    return null
  }

  const trimmed = decoded.replace(/^\/+/, '')
  const candidates = trimmed
    ? [trimmed, join(trimmed, 'index.html'), `${trimmed}.html`]
    : ['index.html']

  for (const candidate of candidates) {
    const target = resolve(root, candidate)
    const rel = relative(root, target)
    if (rel.startsWith('..') || rel.includes(`..${sep}`) || (rel !== '' && rel.startsWith(sep)))
      continue
    if (!existsSync(target) || !statSync(target).isFile())
      continue
    return target
  }

  return null
}

function registerAppProtocol(): void {
  protocol.handle(APP_SCHEME, (request) => {
    let url: URL
    try {
      url = new URL(request.url)
    }
    catch {
      return new Response('Bad request', { status: 400 })
    }

    if (url.hostname !== APP_HOST)
      return new Response('Forbidden', { status: 403 })

    const filePath = resolvePublicFile(url.pathname)
      ?? (request.headers.get('accept')?.includes('text/html') ? resolvePublicFile('/') : null)
    if (!filePath)
      return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })

    return net.fetch(pathToFileURL(filePath).href)
  })
}

function devServerUrl(): string | null {
  if (process.env.ELECTRON_RENDERER_URL)
    return process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && !existsSync(join(publicDir(), 'index.html')))
    return DEV_SERVER_URL
  return null
}

function isDevUrl(url: string): boolean {
  const devUrl = devServerUrl()
  return devUrl !== null && url.startsWith(devUrl)
}

function isAppUrl(url: string): boolean {
  return url.startsWith(`${APP_SCHEME}://${APP_HOST}`)
}

function isExternalWebUrl(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://')
}

function attachNavigationGuards(contents: Electron.WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (isExternalWebUrl(url))
      void shell.openExternal(url)
    return { action: 'deny' }
  })

  contents.on('will-navigate', (event, url) => {
    if (isAppUrl(url) || isDevUrl(url))
      return
    event.preventDefault()
    if (isExternalWebUrl(url))
      void shell.openExternal(url)
  })
}

function loadDevServer(win: BrowserWindow, url: string): void {
  const maxAttempts = 30
  let attempt = 0

  const retry = () => {
    attempt += 1
    if (attempt > maxAttempts || win.isDestroyed())
      return
    setTimeout(() => {
      if (!win.isDestroyed())
        void win.loadURL(url)
    }, 1000)
  }

  win.webContents.on('did-fail-load', (_event, errorCode, _description, validatedURL, isMainFrame) => {
    if (!isMainFrame || validatedURL !== url)
      return
    // Connection refused / address unreachable while `nuxt dev` is still starting.
    if (errorCode === -102 || errorCode === -105 || errorCode === -106)
      retry()
    if (!win.isVisible())
      win.show()
  })

  void win.loadURL(url)
  win.webContents.openDevTools()
}

function loadRenderer(win: BrowserWindow): void {
  const devUrl = devServerUrl()
  if (devUrl) {
    loadDevServer(win, devUrl)
    return
  }

  void win.loadURL(`${APP_SCHEME}://${APP_HOST}/`)
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'QuickPlay',
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  win.once('ready-to-show', () => {
    win.show()
  })

  attachNavigationGuards(win.webContents)
  loadRenderer(win)
}

function boot(): void {
  if (process.platform === 'win32')
    app.setAppUserModelId('app.quickplay.desktop')

  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win)
      return
    if (win.isMinimized())
      win.restore()
    win.focus()
  })

  app.whenReady().then(() => {
    registerAppProtocol()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0)
        createWindow()
    })
  }).catch((error: unknown) => {
    console.error(error)
    app.quit()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin')
      app.quit()
  })
}

if (!app.requestSingleInstanceLock())
  app.quit()
else
  boot()
