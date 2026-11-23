import { Tray, app, nativeTheme } from 'electron'
import { buildTrayMenu } from './menu.js'
import { trayIcon } from './icon.js'

let tray: Tray | null = null

// The app lives in the menu bar (macOS) / notification area (Windows). Hiding
// the Dock icon on macOS and skipping the taskbar on every window keeps the
// running app reachable only through the tray, like a Spotlight-style utility.
export function installTray(): void {
  if (tray)
    return

  const image = trayIcon()
  if (image.isEmpty()) {
    // An empty icon means the pointer is invisible in the menu bar while the
    // Dock stays hidden, i.e. the app looks like it failed to start. Refuse to
    // hide the Dock in that case and surface the problem instead.
    console.error('[tray] icon failed to decode; keeping the Dock icon visible')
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

  // Only hide the Dock after a visible icon exists, so the app can never end up
  // with no way to reach it.
  if (process.platform === 'darwin')
    app.dock?.hide()

  // Rebuild so the appearance checkmarks follow theme changes made from the
  // settings page or another tray instance.
  nativeTheme.on('updated', () => {
    if (!tray || tray.isDestroyed())
      return
    tray.setContextMenu(buildTrayMenu())
  })

  tray = created
}
