import { BrowserWindow, app } from 'electron'
import { installChrome, syncSettingsMaterial } from '../chrome/main.js'
import { watchRendererErrors } from '../crash/main.js'
import { registerRendererContents } from '../host/ipc.js'
import { attachNavigationGuards } from '../host/navigation.js'
import { preloadPath } from '../host/paths.js'
import {
  LIBRARY_SHELL_ARGUMENT,
  LYRICS_SHELL_ARGUMENT,
  ONBOARDING_SHELL_ARGUMENT,
  PLAYER_SHELL_ARGUMENT,
  SEARCH_SHELL_ARGUMENT,
  SETTINGS_SHELL_ARGUMENT,
  type DesktopShell,
} from '../shell/contract.js'
import { setRegularWindowOpen } from './activation.js'

let mainWindow: BrowserWindow | null = null
let settingsWindow: BrowserWindow | null = null
let searchWindow: BrowserWindow | null = null
let playerWindow: BrowserWindow | null = null
let lyricsWindow: BrowserWindow | null = null
let onboardingWindow: BrowserWindow | null = null
let libraryWindow: BrowserWindow | null = null

export function installWindows(): void {
  installChrome(() => ({
    settings: heldWindow('settings'),
    onboarding: heldWindow('onboarding'),
    search: heldWindow('search'),
    library: heldWindow('library'),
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
        : shell === 'player'
          ? [PLAYER_SHELL_ARGUMENT]
          : shell === 'lyrics'
            ? [LYRICS_SHELL_ARGUMENT]
            : shell === 'library'
              ? [LIBRARY_SHELL_ARGUMENT]
              : shell === 'onboarding'
                ? [ONBOARDING_SHELL_ARGUMENT]
                : [],
  }
}

export function showWindow(win: BrowserWindow): void {
  if (win.isMinimized())
    win.restore()
  if (!win.isVisible())
    win.show()
  // Under the accessory policy show() raises the window but does not make the
  // app frontmost, so it can land behind whatever the user was looking at.
  if (process.platform === 'darwin')
    app.focus({ steal: true })
  win.focus()
}

// A regular window (settings) brings back the Dock icon and the app menu; the
// search palette, the player capsule, the lyrics card, and the library sheet are
// panels and stay invisible to the Dock, so they never count. A minimized window
// still counts: an accessory app has no Dock icon, so dropping the policy then
// would strand the window with no way back.
function syncDockPresence(): void {
  const panels = [heldWindow('search'), heldWindow('player'), heldWindow('lyrics'), heldWindow('library')]
  const regular = BrowserWindow.getAllWindows().some(candidate =>
    !candidate.isDestroyed() && !panels.includes(candidate))
  setRegularWindowOpen(regular)
}

export function trackRegularWindow(win: BrowserWindow): void {
  win.once('closed', syncDockPresence)
  syncDockPresence()
}

export function bindWindow(win: BrowserWindow, slot: DesktopShell): void {
  remember(win, slot)

  if (slot !== 'onboarding') {
    win.once('ready-to-show', () => {
      if (win.isDestroyed())
        return
      if (slot === 'settings')
        syncSettingsMaterial(win)
      showWindow(win)
      syncDockPresence()
    })
  }
  win.on('closed', () => {
    forget(win, slot)
    syncDockPresence()
  })
  watchRendererErrors(win.webContents, slot)
  attachNavigationGuards(win.webContents)
}

export function attachSearchWindow(win: BrowserWindow): void {
  remember(win, 'search')
  win.on('closed', () => {
    forget(win, 'search')
  })
  attachNavigationGuards(win.webContents)
}

/**
 * A panel like the palette: no Dock presence, and closing hides it. Registering
 * it here keeps `syncDockPresence` aware of it from the moment it exists.
 */
export function attachCapsule(win: BrowserWindow): void {
  remember(win, 'player')
  win.on('closed', () => {
    forget(win, 'player')
  })
  attachNavigationGuards(win.webContents)
}

/** A panel like the capsule: no Dock presence, and closing hides it. */
export function attachLyrics(win: BrowserWindow): void {
  remember(win, 'lyrics')
  win.on('closed', () => {
    forget(win, 'lyrics')
  })
  attachNavigationGuards(win.webContents)
}

/** A panel like the capsule: docked to a screen edge, hidden on close. */
export function attachLibrary(win: BrowserWindow): void {
  remember(win, 'library')
  win.on('closed', () => {
    forget(win, 'library')
  })
  attachNavigationGuards(win.webContents)
}

export function heldWindow(slot: DesktopShell): BrowserWindow | null {
  const win = slot === 'main'
    ? mainWindow
    : slot === 'settings'
      ? settingsWindow
      : slot === 'search'
        ? searchWindow
        : slot === 'player'
          ? playerWindow
          : slot === 'lyrics'
            ? lyricsWindow
            : slot === 'library'
              ? libraryWindow
              : onboardingWindow
  if (!win || win.isDestroyed())
    return null
  return win
}

function remember(win: BrowserWindow, slot: DesktopShell): void {
  registerRendererContents(win.webContents, slot)
  if (slot === 'onboarding')
    onboardingWindow = win
  else if (slot === 'main')
    mainWindow = win
  else if (slot === 'settings')
    settingsWindow = win
  else if (slot === 'search')
    searchWindow = win
  else if (slot === 'player')
    playerWindow = win
  else if (slot === 'lyrics')
    lyricsWindow = win
  else
    libraryWindow = win
}

function forget(win: BrowserWindow, slot: DesktopShell): void {
  if (slot === 'onboarding' && onboardingWindow === win)
    onboardingWindow = null
  if (slot === 'main' && mainWindow === win)
    mainWindow = null
  if (slot === 'settings' && settingsWindow === win)
    settingsWindow = null
  if (slot === 'search' && searchWindow === win)
    searchWindow = null
  if (slot === 'player' && playerWindow === win)
    playerWindow = null
  if (slot === 'lyrics' && lyricsWindow === win)
    lyricsWindow = null
  if (slot === 'library' && libraryWindow === win)
    libraryWindow = null
}
