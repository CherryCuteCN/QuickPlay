import { app, BrowserWindow, net, protocol } from 'electron'
import { pathToFileURL } from 'node:url'
import { APP_HOST, APP_SCHEME, resolvePublicFile } from './runtime.js'
import { installShell, wantsSettings } from './shell.js'
import { createMainWindow, installWindowChromeChannel, openSettingsWindow, restoreWindowChrome } from './windows.js'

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

function boot(): void {
  app.setName('QuickPlay')

  if (process.platform === 'win32')
    app.setAppUserModelId('app.quickplay.desktop')

  app.on('second-instance', (_event, commandLine) => {
    if (wantsSettings(commandLine))
      openSettingsWindow()
    else
      createMainWindow()
  })

  app.whenReady().then(() => {
    restoreWindowChrome()
    installWindowChromeChannel()
    registerAppProtocol()
    installShell()

    if (wantsSettings(process.argv))
      openSettingsWindow()
    else
      createMainWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0)
        createMainWindow()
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
