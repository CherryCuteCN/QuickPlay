import { BrowserWindow, nativeImage } from 'electron'
import { SETTINGS_ICON_DATA_URL } from './icons.js'
import { attachNavigationGuards, preloadPath, rendererUrl, SETTINGS_SHELL_ARGUMENT, staticBuildReady, useStaticBuild } from './runtime.js'

const SETTINGS_PATH = '/settings/appearance'

let mainWindow: BrowserWindow | null = null
let settingsWindow: BrowserWindow | null = null

function loadStatic(win: BrowserWindow, pathname: string): void {
  useStaticBuild()
  void win.loadURL(rendererUrl(pathname))
}

function loadDevServer(win: BrowserWindow, url: string, pathname: string, devtools: boolean): void {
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
    if (!isMainFrame || validatedURL !== url || win.isDestroyed())
      return
    // Connection refused while `nuxt dev` is still starting.
    if (errorCode === -102 || errorCode === -105 || errorCode === -106) {
      if (staticBuildReady()) {
        loadStatic(win, pathname)
        return
      }
      retry()
    }
  })

  if (devtools) {
    win.webContents.once('did-finish-load', () => {
      if (win.isDestroyed() || !win.webContents.getURL().startsWith(url))
        return
      win.webContents.openDevTools({ mode: 'detach' })
    })
  }

  void win.loadURL(url)
}

function loadRenderer(win: BrowserWindow, pathname: string, devtools: boolean): void {
  const url = rendererUrl(pathname)
  if (url.startsWith('http://') || url.startsWith('https://')) {
    loadDevServer(win, url, pathname, devtools)
    return
  }

  void win.loadURL(url)
}

function webPreferences(shell: 'main' | 'settings'): Electron.WebPreferences {
  return {
    preload: preloadPath(),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    additionalArguments: shell === 'settings' ? [SETTINGS_SHELL_ARGUMENT] : [],
  }
}

function attachTaskbarButton(win: BrowserWindow): void {
  if (process.platform !== 'win32')
    return

  const icon = nativeImage.createFromDataURL(SETTINGS_ICON_DATA_URL)
  if (icon.isEmpty())
    return

  win.setThumbarButtons([
    {
      tooltip: '设置',
      icon,
      click: () => {
        openSettingsWindow()
      },
    },
  ])
}

export function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized())
      mainWindow.restore()
    mainWindow.focus()
    return mainWindow
  }

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'QuickPlay',
    backgroundColor: '#ffffff',
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: webPreferences('main'),
  })

  mainWindow = win
  win.once('ready-to-show', () => {
    win.show()
  })
  win.on('closed', () => {
    if (mainWindow === win)
      mainWindow = null
  })

  attachNavigationGuards(win.webContents)
  attachTaskbarButton(win)
  loadRenderer(win, '/', true)
  return win
}

export function openSettingsWindow(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    if (settingsWindow.isMinimized())
      settingsWindow.restore()
    settingsWindow.show()
    settingsWindow.focus()
    return
  }

  const win = new BrowserWindow({
    width: 920,
    height: 640,
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: '设置',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: webPreferences('settings'),
  })

  settingsWindow = win
  win.once('ready-to-show', () => {
    win.show()
  })
  win.on('closed', () => {
    if (settingsWindow === win)
      settingsWindow = null
  })

  attachNavigationGuards(win.webContents)
  loadRenderer(win, SETTINGS_PATH, false)
}
