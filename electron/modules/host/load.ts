import type { BrowserWindow } from 'electron'
import { staticBuildReady } from './paths.js'
import { rendererUrl, useStaticBuild } from './url.js'

const DEV_LOAD_ATTEMPTS = 30
const DEV_LOAD_DELAY_MS = 1000

function loadStatic(win: BrowserWindow, pathname: string): void {
  useStaticBuild()
  void win.loadURL(rendererUrl(pathname))
}

function loadDevServer(win: BrowserWindow, url: string, pathname: string, devtools: boolean): void {
  let attempt = 0
  let timer: NodeJS.Timeout | undefined
  let stopped = false
  // `electron:dev` sets this so the window must follow the dev server.
  // A static build from an earlier generate is not a substitute for it.
  const devUrlExplicit = Boolean(process.env.ELECTRON_RENDERER_URL)
  const contents = win.webContents

  const stop = () => {
    if (stopped)
      return
    stopped = true
    if (timer !== undefined)
      clearTimeout(timer)
    timer = undefined
    contents.removeListener('did-fail-load', onFail)
    contents.removeListener('did-finish-load', onFinish)
  }

  const onFinish = () => {
    if (win.isDestroyed())
      return
    try {
      if (new URL(contents.getURL()).origin === new URL(url).origin)
        stop()
    }
    catch {
      // A non-URL load is not the dev server.
    }
  }

  const schedule = () => {
    if (stopped || timer !== undefined || win.isDestroyed())
      return
    attempt += 1
    if (attempt > DEV_LOAD_ATTEMPTS) {
      stop()
      if (staticBuildReady())
        loadStatic(win, pathname)
      return
    }
    timer = setTimeout(() => {
      timer = undefined
      if (!stopped && !win.isDestroyed())
        void win.loadURL(url)
    }, DEV_LOAD_DELAY_MS)
  }

  const onFail = (_event: Electron.Event, errorCode: number, _description: string, validatedURL: string, isMainFrame: boolean) => {
    if (!isMainFrame || validatedURL !== url || win.isDestroyed())
      return
    // Connection refused while `nuxt dev` is still starting.
    if (errorCode !== -102 && errorCode !== -105 && errorCode !== -106)
      return
    if (!devUrlExplicit && staticBuildReady()) {
      stop()
      loadStatic(win, pathname)
      return
    }
    schedule()
  }

  contents.on('did-fail-load', onFail)
  contents.on('did-finish-load', onFinish)
  win.once('closed', stop)

  if (devtools) {
    contents.once('did-finish-load', () => {
      if (win.isDestroyed())
        return
      try {
        if (new URL(contents.getURL()).origin !== new URL(url).origin)
          return
      }
      catch {
        return
      }
      contents.openDevTools({ mode: 'detach' })
    })
  }

  void win.loadURL(url)
}

export function loadRenderer(win: BrowserWindow, pathname: string, devtools: boolean): void {
  const url = rendererUrl(pathname)
  if (url.startsWith('http://') || url.startsWith('https://')) {
    loadDevServer(win, url, pathname, devtools)
    return
  }

  void win.loadURL(url)
}
