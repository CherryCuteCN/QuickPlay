import { setTimeout as delay } from 'node:timers/promises'
import { BrowserWindow, screen, type Display } from 'electron'
import { syncSettingsMaterial } from '../chrome/main.js'
import { attachNavigationGuards } from '../host/navigation.js'
import { rendererUrl } from '../host/url.js'
import { setRegularWindowOpen } from '../windows/activation.js'
import { showWindow } from '../windows/registry.js'

const GLOW_LEAD = 3000
// The final note of the bundled intro starts to decay at about 2.4 seconds.
const INTRO_TAIL_START = 2400
const SILENT_LOGO_HOLD = 1450
const LOGO_RUSH_IN = 480
const LOGO_OVER_WINDOW = 620
const GLOW_OUT = 760
const WINDOW_IN = 1150

export function centeredBounds({ bounds, workArea }: Display, width: number, height: number): Electron.Rectangle {
  const centerX = bounds.x + bounds.width / 2
  const centerY = bounds.y + bounds.height / 2
  // Stay inside the usable area without moving the center away from the screen midpoint.
  const radiusX = Math.min(width / 2, centerX - workArea.x, workArea.x + workArea.width - centerX)
  const radiusY = Math.min(height / 2, centerY - workArea.y, workArea.y + workArea.height - centerY)
  const x = Math.ceil(centerX - radiusX)
  const y = Math.ceil(centerY - radiusY)
  return { x, y, width: (centerX - x) * 2, height: (centerY - y) * 2 }
}

async function fade(window: BrowserWindow, from: number, to: number, duration: number): Promise<void> {
  const start = performance.now()
  while (!window.isDestroyed()) {
    const progress = Math.min((performance.now() - start) / duration, 1)
    const eased = progress * progress * (3 - 2 * progress)
    window.setOpacity(from + (to - from) * eased)
    if (progress === 1)
      return
    await delay(16)
  }
}

function showOnboarding(window: BrowserWindow): void {
  setRegularWindowOpen(true)
  syncSettingsMaterial(window)
  showWindow(window)
}

async function fadeInOnboarding(window: BrowserWindow): Promise<void> {
  if (window.isDestroyed())
    return
  window.setOpacity(0)
  showOnboarding(window)
  await fade(window, 0, 1, WINDOW_IN)
}

export async function revealOnboarding(window: BrowserWindow, animated: boolean, onIntroPlayed?: () => void): Promise<void> {
  if (window.isDestroyed())
    return
  const showGlow = animated && (process.platform === 'darwin' || process.platform === 'win32')
  if (!showGlow) {
    window.setOpacity(1)
    showOnboarding(window)
    if (!onIntroPlayed)
      return
  }

  const { bounds } = screen.getDisplayMatching(window.getBounds())
  const glow = new BrowserWindow({
    ...bounds,
    show: false,
    paintWhenInitiallyHidden: false,
    alwaysOnTop: true,
    frame: false,
    transparent: true,
    focusable: false,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    webPreferences: {
      sandbox: true,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false,
    },
  })
  attachNavigationGuards(glow.webContents)
  const destroyGlow = () => {
    if (!glow.isDestroyed())
      glow.destroy()
  }
  glow.setIgnoreMouseEvents(true)
  window.once('closed', destroyGlow)
  try {
    const loaded = await Promise.race([
      glow.loadURL(rendererUrl('/onboarding-glow.html')).then(() => true, () => false),
      delay(2000, false),
    ])

    if (!loaded || glow.isDestroyed()) {
      if (showGlow)
        await fadeInOnboarding(window)
      return
    }
    if (window.isDestroyed())
      return

    let x = 0.5
    let y = 0.5
    if (showGlow) {
      glow.showInactive()
      const content = glow.getContentBounds()
      x = (bounds.x + bounds.width / 2 - content.x) / content.width
      y = (bounds.y + bounds.height / 2 - content.y) / content.height
    }
    const audioMs: number = await glow.webContents.executeJavaScript(
      showGlow ? `startSplash(${x}, ${y}, ${GLOW_LEAD}, ${Boolean(onIntroPlayed)})` : 'playIntro()',
    )
    if (audioMs > 0)
      onIntroPlayed?.()

    if (!showGlow) {
      if (audioMs > 0)
        await delay(audioMs)
      return
    }

    const soundtrack = audioMs > 0 ? delay(audioMs) : Promise.resolve()
    await delay(audioMs > INTRO_TAIL_START ? INTRO_TAIL_START : SILENT_LOGO_HOLD)
    if (window.isDestroyed())
      return

    await glow.webContents.executeJavaScript('rushLogo()')
    await delay(LOGO_RUSH_IN)
    if (window.isDestroyed())
      return

    // The splash stays over the center of the window as the window fades in.
    // Keep its renderer alive for any soundtrack tail after the visual handoff.
    await Promise.all([
      fadeInOnboarding(window),
      delay(LOGO_OVER_WINDOW).then(() => fade(glow, 1, 0, GLOW_OUT)),
      soundtrack,
    ])
  }
  finally {
    window.removeListener('closed', destroyGlow)
    destroyGlow()
  }
}
