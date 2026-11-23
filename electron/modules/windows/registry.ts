import { BrowserWindow } from 'electron'
import { installChrome, syncSettingsMaterial } from '../chrome/main.js'
import { attachNavigationGuards } from '../host/navigation.js'
import { preloadPath } from '../host/paths.js'
import { SETTINGS_SHELL_ARGUMENT, type DesktopShell } from '../shell/contract.js'

let mainWindow: BrowserWindow | null = null
let settingsWindow: BrowserWindow | null = null

export function installWindows(): void {
  installChrome(() => settingsWindow)
}

export function webPreferences(shell: DesktopShell): Electron.WebPreferences {
  return {
    preload: preloadPath(),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    additionalArguments: shell === 'settings' ? [SETTINGS_SHELL_ARGUMENT] : [],
  }
}

export function showWindow(win: BrowserWindow): void {
  if (win.isMinimized())
    win.restore()
  if (!win.isVisible())
    win.show()
  win.focus()
}

export function bindWindow(win: BrowserWindow, slot: DesktopShell): void {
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

export function heldWindow(slot: DesktopShell): BrowserWindow | null {
  const win = slot === 'main' ? mainWindow : settingsWindow
  if (!win || win.isDestroyed())
    return null
  return win
}
