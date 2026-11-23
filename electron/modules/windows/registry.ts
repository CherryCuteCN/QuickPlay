import { BrowserWindow, app } from 'electron'
import { installChrome, syncSettingsMaterial } from '../chrome/main.js'
import { attachNavigationGuards } from '../host/navigation.js'
import { preloadPath } from '../host/paths.js'
import { SEARCH_SHELL_ARGUMENT, SETTINGS_SHELL_ARGUMENT, type DesktopShell } from '../shell/contract.js'

let mainWindow: BrowserWindow | null = null
let settingsWindow: BrowserWindow | null = null
let searchWindow: BrowserWindow | null = null

export function installWindows(): void {
  installChrome(() => ({
    settings: heldWindow('settings'),
    search: heldWindow('search'),
  }))
}

export function webPreferences(shell: DesktopShell): Electron.WebPreferences {
  return {
    preload: preloadPath(),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    additionalArguments: shell === 'settings'
      ? [SETTINGS_SHELL_ARGUMENT]
      : shell === 'search'
        ? [SEARCH_SHELL_ARGUMENT]
        : [],
  }
}

export function showWindow(win: BrowserWindow): void {
  if (win.isMinimized())
    win.restore()
  if (!win.isVisible())
    win.show()
  // With the Dock icon hidden the app is an accessory process: show() alone
  // raises the window but does not make the app frontmost, so it can land
  // behind whatever the user was looking at.
  if (process.platform === 'darwin')
    app.focus({ steal: true })
  win.focus()
}

export function bindWindow(win: BrowserWindow, slot: DesktopShell): void {
  remember(win, slot)

  win.once('ready-to-show', () => {
    if (win.isDestroyed())
      return
    if (slot === 'settings')
      syncSettingsMaterial(win)
    showWindow(win)
  })
  win.on('closed', () => {
    forget(win, slot)
  })
  attachNavigationGuards(win.webContents)
}

export function attachSearchWindow(win: BrowserWindow): void {
  remember(win, 'search')
  win.on('closed', () => {
    forget(win, 'search')
  })
  attachNavigationGuards(win.webContents)
}

export function heldWindow(slot: DesktopShell): BrowserWindow | null {
  const win = slot === 'main' ? mainWindow : slot === 'settings' ? settingsWindow : searchWindow
  if (!win || win.isDestroyed())
    return null
  return win
}

function remember(win: BrowserWindow, slot: DesktopShell): void {
  if (slot === 'main')
    mainWindow = win
  else if (slot === 'settings')
    settingsWindow = win
  else
    searchWindow = win
}

function forget(win: BrowserWindow, slot: DesktopShell): void {
  if (slot === 'main' && mainWindow === win)
    mainWindow = null
  if (slot === 'settings' && settingsWindow === win)
    settingsWindow = null
  if (slot === 'search' && searchWindow === win)
    searchWindow = null
}
