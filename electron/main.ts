import { app, net, protocol, session } from 'electron'
import { pathToFileURL } from 'node:url'
import { APP_HOST, APP_SCHEME, devServerUrl, resolvePublicFile } from './runtime.js'
import { installQQMusicAuth } from './qqmusic.js'
import { installShell, wantsSettings } from './shell.js'
import { installWindowChromeChannel, openSettingsWindow, restoreWindowChrome } from './windows.js'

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

// The static Nuxt output inlines its hydration payload, the color-mode script
// and a style tag, so inline script/style have to stay allowed. Everything else
// is locked to the app scheme: no remote origins, no plugins, no framing.
// `unsafe-eval` is deliberately absent — nothing in `.output/public` uses it, and
// allowing it would re-trigger Electron's insecure-CSP warning.
const CONTENT_SECURITY_POLICY = [
  'default-src \'self\'',
  'script-src \'self\' \'unsafe-inline\'',
  'style-src \'self\' \'unsafe-inline\'',
  'font-src \'self\' data:',
  'img-src \'self\' data: blob:',
  'media-src \'self\'',
  'connect-src \'self\'',
  'object-src \'none\'',
  'base-uri \'self\'',
  'form-action \'none\'',
  'frame-ancestors \'none\'',
].join('; ')

// Dev pages come from the Vite server, which serves the app over http and drives
// HMR over a websocket — possibly on another local port — and Nuxt DevTools opens
// its own socket too. So every local origin stays reachable, while `unsafe-eval`
// stays forbidden: nothing in the app evaluates strings as code.
function devContentSecurityPolicy(): string {
  const local = ['http://localhost:*', 'http://127.0.0.1:*']
  const sockets = ['ws://localhost:*', 'ws://127.0.0.1:*']
  return [
    'default-src \'self\'',
    `script-src 'self' 'unsafe-inline' ${local.join(' ')}`,
    `style-src 'self' 'unsafe-inline' ${local.join(' ')}`,
    'font-src \'self\' data:',
    `img-src 'self' data: blob: ${local.join(' ')}`,
    'media-src \'self\'',
    `connect-src 'self' ${local.join(' ')} ${sockets.join(' ')}`,
    'object-src \'none\'',
    'base-uri \'self\'',
    'form-action \'none\'',
  ].join('; ')
}

// The packaged build answers through the `app://` handler above. A dev window
// talks to the Vite server instead, so its CSP has to be attached to the
// response headers — otherwise Electron warns about a missing policy on every
// launch. Only the top-level document is touched: Nuxt DevTools renders in a
// same-origin iframe whose own bundle would break under this policy.
function installDevContentSecurityPolicy(): void {
  const devUrl = devServerUrl()
  if (!devUrl)
    return
  const origin = new URL(devUrl).origin
  const policy = devContentSecurityPolicy()
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType !== 'mainFrame' || !details.url.startsWith(origin))
      return callback({})
    const headers = details.responseHeaders ?? {}
    const existing = Object.keys(headers).some(key => key.toLowerCase() === 'content-security-policy')
    if (existing)
      return callback({})
    callback({ responseHeaders: { ...headers, 'Content-Security-Policy': [policy] } })
  })
}

async function serveFile(filePath: string): Promise<Response> {
  const file = await net.fetch(pathToFileURL(filePath).href)
  const headers = new Headers(file.headers)
  headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY)
  return new Response(file.body, { status: file.status, statusText: file.statusText, headers })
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

    return serveFile(filePath)
  })
}

function boot(): void {
  app.setName('QuickPlay')

  if (process.platform === 'win32')
    app.setAppUserModelId('app.quickplay.desktop')

  app.on('second-instance', (_event, commandLine) => {
    // No home page exists yet, so a plain second launch opens nothing; only
    // the explicit settings request shows a window.
    if (wantsSettings(commandLine))
      openSettingsWindow()
  })

  app.whenReady().then(() => {
    restoreWindowChrome()
    installWindowChromeChannel()
    installQQMusicAuth()
    installDevContentSecurityPolicy()
    registerAppProtocol()
    installShell()

    // No home page yet — launch stays windowless unless settings are asked for.
    if (wantsSettings(process.argv))
      openSettingsWindow()

    app.on('activate', () => {
      // Dock re-activation has nothing meaningful to show while the home page
      // is absent; keep the app alive without summoning a blank window.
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
