import { Tray, nativeTheme } from 'electron'
import { trayIcon } from '../branding/index.js'
import { logger } from '../log/index.js'
import { setTrayAvailable } from '../windows/activation.js'
import { buildTrayMenu } from './menu.js'

const log = logger('tray')

let tray: Tray | null = null

// The app lives in the menu bar (macOS) / notification area (Windows). Dropping
// to the accessory activation policy on macOS and skipping the taskbar on every
// window keeps the running app reachable only through the tray, like a
// Spotlight-style utility.
export function installTray(): void {
  if (tray)
    return

  const image = trayIcon()
  if (image.isEmpty()) {
    // An empty icon means the pointer is invisible in the menu bar while the
    // Dock stays hidden, i.e. the app looks like it failed to start. Refuse to
    // drop the Dock icon in that case and surface the problem instead.
    log.error('托盘图标无法解码，保留 Dock 图标')
    setTrayAvailable(false)
    return
  }

  const created = new Tray(image)
  created.setToolTip('QuickPlay')

  // setContextMenu opens the menu on right click (both platforms) and on left
  // click (macOS). Windows needs the explicit popUpContextMenu below so either
  // button surfaces the same options there too.
  created.setContextMenu(buildTrayMenu())
  if (process.platform === 'win32') {
    created.on('click', () => {
      if (!created.isDestroyed())
        created.popUpContextMenu(buildTrayMenu())
    })
  }

  // Only drop to the menu-bar-only policy once a visible icon exists, so the
  // app can never end up with no way to reach it.
  setTrayAvailable(true)

  // Rebuild so the appearance checkmarks follow theme changes made from the
  // settings page or another tray instance. Windows and Linux also need the
  // glyph redrawn: they never recolour a tray image themselves, so a light
  // taskbar would leave a white mark invisible without this.
  nativeTheme.on('updated', () => {
    if (!tray || tray.isDestroyed())
      return
    tray.setContextMenu(buildTrayMenu())
    if (process.platform !== 'darwin')
      tray.setImage(trayIcon())
  })

  tray = created
}
