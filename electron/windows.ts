import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, nativeImage, nativeTheme } from 'electron'
import { SETTINGS_ICON_DATA_URL } from './icons.js'
import { attachNavigationGuards, preloadPath, rendererUrl, SETTINGS_SHELL_ARGUMENT, staticBuildReady, useStaticBuild } from './runtime.js'
import { isThemePreference, WINDOW_CHROME_READ, WINDOW_CHROME_WRITE, type ThemePreference } from './shared.js'

const SETTINGS_PATH = '/settings/appearance'
const TITLE_BAR_HEIGHT = 64
const DEV_LOAD_ATTEMPTS = 30
const DEV_LOAD_DELAY_MS = 1000

let mainWindow: BrowserWindow | null = null
let settingsWindow: BrowserWindow | null = null
let chromeChannelReady = false

// macOS vibrancy material. `popover` is the thinnest one that still tracks
// the app appearance (`nativeTheme.themeSource`). Thicker materials
// (`under-window`, `sidebar`, `content`, `hud`) wash the desktop out.
const MAC_VIBRANCY = 'popover' as const

function chromePreferencePath(): string {
  return join(app.getPath('userData'), 'window-chrome.json')
}

function readThemePreference(): ThemePreference {
  try {
    const raw: unknown = JSON.parse(readFileSync(chromePreferencePath(), 'utf8'))
    if (typeof raw === 'object' && raw !== null && 'preference' in raw && isThemePreference(raw.preference))
      return raw.preference
  }
  catch {
    // First launch has no saved preference. Follow the system.
  }
  return 'system'
}

function writeThemePreference(preference: ThemePreference): void {
  try {
    writeFileSync(chromePreferencePath(), JSON.stringify({ preference }))
  }
  catch {
    // The in-memory theme still applies for this session.
  }
}

function canvasColor(): string {
  return nativeTheme.shouldUseDarkColors ? '#09090b' : '#ffffff'
}

function syncSettingsMaterial(win: BrowserWindow): void {
  if (win.isDestroyed())
    return
  const dark = nativeTheme.shouldUseDarkColors
  // An appearance change drops the vibrancy / acrylic layer. Set it again or
  // the dark wash paints on an opaque window.
  if (process.platform === 'darwin')
    win.setVibrancy(MAC_VIBRANCY)
  if (process.platform === 'win32')
    win.setBackgroundMaterial('acrylic')
  if (process.platform !== 'darwin')
    win.setTitleBarOverlay(titleBarOverlay(dark))
}

export function restoreWindowChrome(): void {
  nativeTheme.themeSource = readThemePreference()
}

function titleBarOverlay(dark: boolean): Electron.TitleBarOverlay {
  return {
    // Transparent so the page shows through and no system title strip is painted.
    color: '#00000000',
    symbolColor: dark ? '#fafafa' : '#18181b',
    height: TITLE_BAR_HEIGHT,
  }
}

export function installWindowChromeChannel(): void {
  if (chromeChannelReady)
    return
  chromeChannelReady = true

  ipcMain.on(WINDOW_CHROME_READ, (event) => {
    event.returnValue = nativeTheme.themeSource
  })

  ipcMain.on(WINDOW_CHROME_WRITE, (event, preference: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || win.isDestroyed() || !isThemePreference(preference))
      return
    if (nativeTheme.themeSource === preference)
      return

    nativeTheme.themeSource = preference
    writeThemePreference(preference)
  })

  nativeTheme.on('updated', () => {
    if (!settingsWindow || settingsWindow.isDestroyed())
      return
    syncSettingsMaterial(settingsWindow)
  })
}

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

function showWindow(win: BrowserWindow): void {
  if (win.isMinimized())
    win.restore()
  if (!win.isVisible())
    win.show()
  win.focus()
}

function bindWindow(win: BrowserWindow, slot: 'main' | 'settings'): void {
  if (slot === 'main')
    mainWindow = win
  else
    settingsWindow = win

  win.once('ready-to-show', () => {
    if (win.isDestroyed())
      return
    if (slot === 'settings')
      syncSettingsMaterial(win)
    win.show()
  })
  win.on('closed', () => {
    if (slot === 'main' && mainWindow === win)
      mainWindow = null
    if (slot === 'settings' && settingsWindow === win)
      settingsWindow = null
  })
  attachNavigationGuards(win.webContents)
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
    showWindow(mainWindow)
    return mainWindow
  }

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'QuickPlay',
    backgroundColor: canvasColor(),
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: webPreferences('main'),
  })

  bindWindow(win, 'main')
  attachTaskbarButton(win)
  loadRenderer(win, '/', true)
  return win
}

export function openSettingsWindow(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    showWindow(settingsWindow)
    return
  }

  const dark = nativeTheme.shouldUseDarkColors
  const win = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 920,
    minHeight: 640,
    show: false,
    title: '设置',
    backgroundColor: '#00000000',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin'
      ? { height: TITLE_BAR_HEIGHT }
      : titleBarOverlay(dark),
    // No `transparent`: Electron answers it with `[NSWindow setBackgroundColor:clearColor]`,
    // and a clear window background makes AppKit drop its shadow and the hairline
    // highlight macOS draws along the edge. What is left reads as a hard 1px dark
    // outline hugging the rounded corners. Vibrancy already makes the window
    // translucent (the vibrant view blurs the desktop behind it) and the page keeps
    // its transparent background, so the glass is unchanged without it.
    ...(process.platform === 'darwin'
      ? {
          vibrancy: MAC_VIBRANCY,
          visualEffectState: 'active' as const,
          trafficLightPosition: { x: 22, y: 25 },
        }
      : {}),
    ...(process.platform === 'win32' ? { backgroundMaterial: 'acrylic' as const } : {}),
    webPreferences: webPreferences('settings'),
  })

  bindWindow(win, 'settings')
  loadRenderer(win, SETTINGS_PATH, false)
}
