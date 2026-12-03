import { mkdirSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { app } from 'electron'
import { restoreChrome } from './modules/chrome/main.js'
import { installCrashHandlers, reportStartupFailure } from './modules/crash/index.js'
import { DIAG_ACCOUNT_ARGUMENT, runAccountDiagnostic } from './diag/account.js'
import { runCrashVerification, VERIFY_CRASH_ARGUMENT } from './diag/verify-crash.js'
import { installHost, registerPrivilegedScheme } from './modules/host/index.js'
import { captureConsole, installLogFile, logger } from './modules/log/index.js'
import { installMedia } from './modules/media/index.js'
import { installOnboarding } from './modules/onboarding/main.js'
import { installNotifyModule } from './modules/notify/index.js'
import { installLyrics } from './modules/windows/lyrics.js'
import { installLibraryModule } from './modules/library/index.js'
import { installPlayer } from './modules/windows/player.js'
import { installProviders } from './modules/providers/index.js'
import { registerSearchIpc } from './modules/search/main.js'
import { installShortcuts } from './modules/shortcuts/main.js'
import { refreshShellMenu, wantsSettings } from './modules/shell/main.js'
import { startWithoutDockIcon } from './modules/windows/activation.js'
import { installSearch } from './modules/windows/search.js'
import { installWindows, openSettingsWindow } from './modules/windows/index.js'
import { installUpdaterModule } from './modules/updater/main.js'
import { installTray } from './modules/tray/main.js'

registerPrivilegedScheme()

// The log bus is the first thing that exists: everything below is reported
// through it, and a failure before this point could only reach a terminal.
captureConsole()
installCrashHandlers()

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

  // Same shape: a development check of the crash path, also invisible to users.
  if (isCrashVerification()) {
    void app.whenReady()
      .then(() => runCrashVerification())
      .catch((error: unknown) => reportStartupFailure(error))
    return
  }

  let openOnboarding = () => false
  app.on('second-instance', (_event, commandLine) => {
    if (!openOnboarding() && wantsSettings(commandLine))
      openSettingsWindow()
  })

  app.whenReady().then(() => {
    openOnboarding = installOnboarding()
    // Attach the file sink now that the user-data path exists. Before this the
    // ring in memory is the only record, which is enough to report a failure
    // during ready itself.
    installLogFile()
    logger('app').info('QuickPlay 启动', {
      version: app.getVersion(),
      packaged: app.isPackaged,
      platform: process.platform,
    })

    restoreChrome()
    installTray()
    installWindows()
    installUpdaterModule()
    installSearch()
    installPlayer()
    installLibraryModule()
    registerSearchIpc()
    installProviders()
    installMedia()
    // After the media module: the banner listens to the snapshots that module
    // validates and fans out, so subscribing before it exists would miss the
    // first song of the session.
    installNotifyModule()
    installHost()
    installLyrics()
    installShortcuts(refreshShellMenu)

    // Every renderer reports its `console.error` into the log bus, so a page
    // that throws reaches the same native error box as a main-process failure.
    // The hook lives in `registry.ts`, where every window is bound.

    if (!openOnboarding() && wantsSettings(process.argv))
      openSettingsWindow()

    app.on('activate', () => {
      openOnboarding()
    })
  }).catch((error: unknown) => {
    // A failed boot has no window to fall back into, so the native error box is
    // the only way to tell the user; the app exits after they dismiss it.
    reportStartupFailure(error)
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
 * concurrently is harmless. The crash verification has the same requirement.
 */
function isAccountDiagnostic(): boolean {
  return !app.isPackaged && process.argv.includes(DIAG_ACCOUNT_ARGUMENT)
}

function isCrashVerification(): boolean {
  return !app.isPackaged && process.argv.includes(VERIFY_CRASH_ARGUMENT)
}

/** True when this launch is a development diagnostic, which skips the lock. */
function isDiagnosticLaunch(): boolean {
  return isAccountDiagnostic() || isCrashVerification()
}

const testProfileArgument = '--test-profile='
const testProfile = process.argv.find(argument => argument.startsWith(testProfileArgument))?.slice(testProfileArgument.length)
if (!app.isPackaged && testProfile !== undefined) {
  if (!isAbsolute(testProfile))
    throw new Error('--test-profile requires an absolute directory path')
  mkdirSync(testProfile, { recursive: true })
  app.setPath('userData', testProfile)
  app.setPath('sessionData', testProfile)
}

if (!isDiagnosticLaunch() && !app.requestSingleInstanceLock())
  app.quit()
else
  boot()
