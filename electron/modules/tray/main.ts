import { Tray, nativeTheme, type Menu } from 'electron'
import { trayIcon } from '../branding/index.js'
import { logger } from '../log/index.js'
import { onMediaTransport } from '../media/main.js'
import { onShortcutsChanged } from '../shortcuts/main.js'
import { setTrayAvailable } from '../windows/activation.js'
import { buildTrayMenu, syncTrayTransport } from './menu.js'

const log = logger('tray')

let tray: Tray | null = null
/** The menu currently attached, kept so its transport rows can be repainted. */
let menu: Menu | null = null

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
    log.error('Could not decode the tray icon. Keeping the Dock icon visible.')
    setTrayAvailable(false)
    return
  }

  const created = new Tray(image)
  created.setToolTip('QuickPlay')

  menu = buildTrayMenu()
  // setContextMenu opens the menu on right click (both platforms) and on left
  // click (macOS). Windows needs the explicit popUpContextMenu below so either
  // button surfaces the same options there too.
  created.setContextMenu(menu)
  if (process.platform === 'win32') {
    created.on('click', () => {
      if (!created.isDestroyed())
        created.popUpContextMenu(menu ?? buildTrayMenu())
    })
  }

  // Only drop to the menu-bar-only policy once a visible icon exists, so the
  // app can never end up with no way to reach it.
  setTrayAvailable(true)

  // A menu's contents cannot change after it is built — a native menu on macOS
  // is snapshotted when it opens — so the rows that depend on other state are
  // refreshed by handing the tray a new menu. That is safe here because these
  // two triggers cannot happen while a menu is open: the theme is changed from
  // the settings window, and a rebind from the settings page.
  const rebuild = (): void => {
    if (!tray || tray.isDestroyed())
      return
    menu = buildTrayMenu()
    tray.setContextMenu(menu)
  }

  // Windows and Linux never recolour a tray image themselves, so a light taskbar
  // would leave a white mark invisible without this.
  nativeTheme.on('updated', () => {
    rebuild()
    if (tray && !tray.isDestroyed() && process.platform !== 'darwin')
      tray.setImage(trayIcon())
  })

  // A rebound shortcut has to reach the menu, or the glyph beside its row keeps
  // advertising a key that no longer does anything.
  onShortcutsChanged(() => {
    rebuild()
  })

  // Playback is the opposite case: its one interesting moment *is* with the menu
  // open, so its rows are repainted in place rather than rebuilt.
  onMediaTransport(() => {
    if (tray && !tray.isDestroyed() && menu)
      syncTrayTransport(menu)
  })

  tray = created
}
