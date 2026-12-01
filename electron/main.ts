import { app } from 'electron'
import { restoreChrome } from './modules/chrome/main.js'
import { DIAG_ACCOUNT_ARGUMENT, runAccountDiagnostic } from './diag/account.js'
import { installHost, registerPrivilegedScheme } from './modules/host/index.js'
import { installMedia } from './modules/media/index.js'
import { installLyrics } from './modules/windows/lyrics.js'
import { installPlayer } from './modules/windows/player.js'
import { installProviders } from './modules/providers/index.js'
import { registerSearchIpc } from './modules/search/main.js'
import { installShortcuts } from './modules/shortcuts/main.js'
import { refreshShellMenu, wantsSettings } from './modules/shell/main.js'
import { startWithoutDockIcon } from './modules/windows/activation.js'
import { installSearch } from './modules/windows/search.js'
import { installWindows, openSettingsWindow } from './modules/windows/index.js'
import { installTray } from './modules/tray/main.js'

registerPrivilegedScheme()

function boot(): void {
  app.setName('QuickPlay')

  // Linux gets its own MPRIS service from the main process (see
  // modules/media/mpris.ts) so panels show a real app identity. Chromium's
  // built-in bridge would register a second, per-instance player name that
  // fights ours, so it is turned off there. macOS and Windows keep it: that is
  // exactly what maps `navigator.mediaSession` onto Now Playing and SMTC.
  if (process.platform === 'linux')
    app.commandLine.appendSwitch('disable-features', 'MediaSessionService')

  // The packaged app already boots as an accessory process (LSUIElement), but
  // `electron .` in development runs inside Electron.app, which owns a Dock
  // icon. Dropping the policy before anything else keeps the dev start from
  // painting one; the tray installation below re-applies the same state for the
  // packaged case.
  if (!app.isPackaged)
    startWithoutDockIcon()

  if (process.platform === 'win32')
    app.setAppUserModelId('app.quickplay.desktop')

  // A development aid, so it runs before the tray and windows are installed and
  // exits without ever showing a window. It is not reachable from the app UI.
  if (isAccountDiagnostic()) {
    void runAccountDiagnostic()
    return
  }

  app.on('second-instance', (_event, commandLine) => {
    // No home page exists yet, so a plain second launch opens nothing; only
    // the explicit settings request shows a window.
    if (wantsSettings(commandLine))
      openSettingsWindow()
  })

  app.whenReady().then(() => {
    restoreChrome()
    installTray()
    installWindows()
    installSearch()
    installPlayer()
    installLyrics()
    registerSearchIpc()
    installProviders()
    installMedia()
    installHost()
    installShortcuts(refreshShellMenu)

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
    // Tray-resident app: closing every window keeps the process alive so the
    // tray icon and global shortcuts stay usable. Quit lives in the tray menu.
  })
}

/**
 * The account diagnostic must run even while the dev app is open, so it skips
 * the single-instance lock that would otherwise make this second launch exit
 * immediately. It reads the same saved credential file, so running twice
 * concurrently is harmless.
 */
function isAccountDiagnostic(): boolean {
  return process.argv.includes(DIAG_ACCOUNT_ARGUMENT)
}

if (!isAccountDiagnostic() && !app.requestSingleInstanceLock())
  app.quit()
else
  boot()
