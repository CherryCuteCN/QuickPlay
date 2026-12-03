import { onDesktopMessage } from '../host/ipc.js'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, nativeTheme } from 'electron'
import { isThemePreference, WINDOW_CHROME_CHANGED, WINDOW_CHROME_READ, WINDOW_CHROME_WRITE, type ThemePreference } from './contract.js'

export const TITLE_BAR_HEIGHT = 64

let chromeChannelReady = false

// macOS vibrancy material. `popover` is the thinnest one that still tracks
// the app appearance (`nativeTheme.themeSource`). Thicker materials
// (`under-window`, `sidebar`, `content`, `hud`) wash the desktop out.
export const MAC_VIBRANCY = 'popover' as const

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

export function canvasColor(): string {
  return nativeTheme.shouldUseDarkColors ? '#09090b' : '#ffffff'
}

export interface GlassWindows {
  settings: BrowserWindow | null
  onboarding: BrowserWindow | null
  search: BrowserWindow | null
  library: BrowserWindow | null
}

export function syncGlass(win: BrowserWindow): void {
  if (win.isDestroyed())
    return
  // An appearance change drops the vibrancy / acrylic layer. Set it again or
  // the dark wash paints on an opaque window.
  if (process.platform === 'darwin')
    win.setVibrancy(MAC_VIBRANCY)
  if (process.platform === 'win32')
    win.setBackgroundMaterial('acrylic')
}

export function syncSettingsMaterial(win: BrowserWindow): void {
  syncGlass(win)
  if (win.isDestroyed() || process.platform === 'darwin')
    return
  win.setTitleBarOverlay(titleBarOverlay(nativeTheme.shouldUseDarkColors))
}

export function restoreChrome(): void {
  nativeTheme.themeSource = readThemePreference()
}

// Single entry point for every theme source (settings page, tray menu). Keeps
// the persisted file and the native appearance in sync.
export function applyThemePreference(preference: ThemePreference): void {
  if (nativeTheme.themeSource === preference)
    return
  nativeTheme.themeSource = preference
  writeThemePreference(preference)
}

export function titleBarOverlay(dark: boolean): Electron.TitleBarOverlay {
  return {
    // Transparent so the page shows through and no system title strip is painted.
    color: '#00000000',
    symbolColor: dark ? '#fafafa' : '#18181b',
    height: TITLE_BAR_HEIGHT,
  }
}

export function settingsWindowChrome(): Electron.BrowserWindowConstructorOptions {
  return {
    backgroundColor: '#00000000',
    autoHideMenuBar: true,
    skipTaskbar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin'
      ? { height: TITLE_BAR_HEIGHT }
      : titleBarOverlay(nativeTheme.shouldUseDarkColors),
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
  }
}

export function installChrome(glassWindows: () => GlassWindows): void {
  if (chromeChannelReady)
    return
  chromeChannelReady = true

  onDesktopMessage(WINDOW_CHROME_READ, (event) => {
    event.returnValue = nativeTheme.themeSource
  })

  onDesktopMessage(WINDOW_CHROME_WRITE, (event, preference: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || win.isDestroyed() || !isThemePreference(preference))
      return
    applyThemePreference(preference)
  })

  nativeTheme.on('updated', () => {
    const { settings, onboarding, search, library } = glassWindows()
    if (settings && !settings.isDestroyed())
      syncSettingsMaterial(settings)
    if (onboarding)
      syncSettingsMaterial(onboarding)
    if (search)
      syncGlass(search)
    if (library)
      syncGlass(library)

    // Theme changes can originate outside any window (tray menu). Every open
    // renderer must hear about it or its color mode goes stale until reload.
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && !win.webContents.isDestroyed())
        win.webContents.send(WINDOW_CHROME_CHANGED, nativeTheme.themeSource)
    }
  })
}
