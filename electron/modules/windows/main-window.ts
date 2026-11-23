import { BrowserWindow, nativeImage } from 'electron'
import { canvasColor } from '../chrome/main.js'
import { loadRenderer } from '../host/load.js'
import { SETTINGS_ICON_DATA_URL } from './icon.js'
import { bindWindow, heldWindow, showWindow, webPreferences } from './registry.js'
import { openSettingsWindow } from './settings.js'

function attachTaskbarButton(win: BrowserWindow): void {
  if (process.platform !== 'win32')
    return

  const icon = nativeImage.createFromDataURL(SETTINGS_ICON_DATA_URL)
  if (icon.isEmpty())
    return

  win.setThumbarButtons([
    {
      tooltip: '设置',
      icon,
      click: () => {
        openSettingsWindow()
      },
    },
  ])
}

export function createMainWindow(): BrowserWindow {
  const existing = heldWindow('main')
  if (existing) {
    showWindow(existing)
    return existing
  }

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'QuickPlay',
    backgroundColor: canvasColor(),
    autoHideMenuBar: process.platform !== 'darwin',
    // Tray-resident app: the window must not pin itself to the taskbar.
    skipTaskbar: true,
    webPreferences: webPreferences('main'),
  })

  bindWindow(win, 'main')
  attachTaskbarButton(win)
  loadRenderer(win, '/', true)
  return win
}
