import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, nativeImage, nativeTheme } from 'electron'
import { SETTINGS_ICON_DATA_URL } from './icons.js'
import { attachNavigationGuards, preloadPath, rendererUrl, SETTINGS_SHELL_ARGUMENT, staticBuildReady, useStaticBuild } from './runtime.js'

const SETTINGS_PATH = '/settings/appearance'
const TITLE_BAR_HEIGHT = 64
// Keep this channel aligned with the preload bridge.
const WINDOW_CHROME_CHANNEL = 'quickplay:window-chrome'

let mainWindow: BrowserWindow | null = null
let settingsWindow: BrowserWindow | null = null
let chromeChannelReady = false

// macOS vibrancy material. `popover` is the thinnest one that still tracks
// the app appearance (`nativeTheme.themeSource`). Thicker materials
// (`under-window`, `sidebar`, `content`, `hud`) wash the desktop out.
const MAC_VIBRANCY = 'popover' as const
const THEME_PREFERENCES = ['system', 'light', 'dark'] as const

type ThemePreference = (typeof THEME_PREFERENCES)[number]

function isThemePreference(value: unknown): value is ThemePreference {
  return THEME_PREFERENCES.some(preference => preference === value)
}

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

function syncSettingsMaterial(win: BrowserWindow): void {
  const dark = nativeTheme.shouldUseDarkColors
  if (process.platform === 'darwin')
    win.setVibrancy(MAC_VIBRANCY)
  if (process.platform === 'win32')
    win.setBackgroundMaterial('acrylic')
  if (process.platform === 'win32' || process.platform === 'linux')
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

function installWindowChromeChannel(): void {
  if (chromeChannelReady)
    return
  chromeChannelReady = true

  ipcMain.on(WINDOW_CHROME_CHANNEL, (event, preference: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || win.isDestroyed() || win !== settingsWindow || !isThemePreference(preference))
      return

    nativeTheme.themeSource = preference
    writeThemePreference(preference)
    syncSettingsMaterial(win)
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
  const maxAttempts = 30
  let attempt = 0
  // `electron:dev` sets this so the window must follow the dev server.
  // A static build from an earlier generate is not a substitute for it.
  const devUrlExplicit = Boolean(process.env.ELECTRON_RENDERER_URL)

  const retry = () => {
    attempt += 1
    if (win.isDestroyed())
      return
    if (attempt > maxAttempts) {
      if (staticBuildReady())
        loadStatic(win, pathname)
      return
    }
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
      if (!devUrlExplicit && staticBuildReady()) {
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

  installWindowChromeChannel()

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
    ...(process.platform === 'darwin'
      ? {
          transparent: true,
          vibrancy: MAC_VIBRANCY,
          visualEffectState: 'active' as const,
          trafficLightPosition: { x: 22, y: 25 },
        }
      : {}),
    ...(process.platform === 'win32' ? { backgroundMaterial: 'acrylic' as const } : {}),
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
