import { handleDesktopRequest } from '../host/ipc.js'
import { app, BrowserWindow, screen, type IpcMainInvokeEvent } from 'electron'
import { settingsWindowChrome } from '../chrome/main.js'
import { centeredBounds, revealOnboarding } from './reveal.js'
import { loadRenderer } from '../host/load.js'
import { logger } from '../log/index.js'
import { bindWindow, heldWindow, showWindow, webPreferences } from '../windows/registry.js'
import { openSettingsWindow } from '../windows/settings.js'
import { ONBOARDING_FINISH, ONBOARDING_PATH, ONBOARDING_READY, ONBOARDING_REVEAL } from './contract.js'
import { onboardingStore } from './store.js'

export function installOnboarding(): (() => boolean) {
  let store: ReturnType<typeof onboardingStore>
  try {
    store = onboardingStore(app.getPath('userData'))
  }
  catch (error) {
    logger('onboarding').warn('Could not initialize first-run state', { error })
    return () => false
  }

  function senderWindow(event: IpcMainInvokeEvent): BrowserWindow {
    const win = heldWindow('onboarding')
    if (
      !win
      || event.sender !== win.webContents
      || event.senderFrame !== win.webContents.mainFrame
      || new URL(event.senderFrame.url).pathname.replace(/\/$/, '') !== ONBOARDING_PATH
    )
      throw new Error('Invalid onboarding window')
    return win
  }

  handleDesktopRequest(ONBOARDING_READY, (event) => {
    senderWindow(event)
    return { languages: app.getPreferredSystemLanguages() }
  })
  let reveal: Promise<void> | undefined
  handleDesktopRequest(ONBOARDING_REVEAL, (event, animated: unknown) => {
    const win = senderWindow(event)
    reveal ??= revealOnboarding(win, animated === true, store.hasIntro() ? store.claimIntro : undefined).catch((error: unknown) => {
      logger('onboarding').warn('Could not animate the first-run window', { error })
      return revealOnboarding(win, false)
    })
    return reveal
  })
  handleDesktopRequest(ONBOARDING_FINISH, (event) => {
    const win = senderWindow(event)
    store.finish()
    openSettingsWindow()
    win.close()
  })

  return () => {
    if (!store.pending())
      return false
    const existing = heldWindow('onboarding')
    if (existing) {
      if (existing.isVisible() || existing.isMinimized())
        showWindow(existing)
      return true
    }

    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const bounds = centeredBounds(display, 1080, 760)
    const win = new BrowserWindow({
      ...bounds,
      minWidth: Math.min(640, bounds.width),
      minHeight: Math.min(520, bounds.height),
      show: false,
      paintWhenInitiallyHidden: false,
      title: 'QuickPlay',
      ...settingsWindowChrome(),
      webPreferences: webPreferences('onboarding'),
    })
    bindWindow(win, 'onboarding')
    win.once('closed', () => { reveal = undefined })
    loadRenderer(win, ONBOARDING_PATH, false)
    return true
  }
}
