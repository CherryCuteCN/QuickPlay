import { BrowserWindow, nativeTheme } from 'electron'
import { MAC_VIBRANCY, TITLE_BAR_HEIGHT, titleBarOverlay } from '../chrome/main.js'
import { loadRenderer } from '../host/load.js'
import { setRegularWindowOpen } from './activation.js'
import { bindWindow, heldWindow, showWindow, webPreferences } from './registry.js'

const SETTINGS_PATH = '/settings/appearance'

export function openSettingsWindow(): void {
  const existing = heldWindow('settings')
  if (existing) {
    showWindow(existing)
    return
  }

  // Raise the activation policy *before* the window exists so the Dock icon and
  // the app menu (Cmd+W / Cmd+Q / Edit) are already in place when it appears,
  // instead of the menu bar popping in a frame later. `registry.ts` drops the
  // policy again once this window closes.
  setRegularWindowOpen(true)

  const dark = nativeTheme.shouldUseDarkColors
  const win = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 920,
    minHeight: 640,
    show: false,
    title: '设置',
    backgroundColor: '#00000000',
    autoHideMenuBar: true,
    // Tray-resident app: settings opens from the tray, not a taskbar entry.
    skipTaskbar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin'
      ? { height: TITLE_BAR_HEIGHT }
      : titleBarOverlay(dark),
    // No `transparent`: Electron answers it with `[NSWindow setBackgroundColor:clearColor]`,
    // and a clear window background makes AppKit drop its shadow and the hairline
    // highlight macOS draws along the edge. What is left reads as a hard 1px dark
    // outline hugging the rounded corners. Vibrancy already makes the window
    // translucent (the vibrant view blurs the desktop behind it) and the page keeps
    // its transparent background, so the glass is unchanged without it.
    ...(process.platform === 'darwin'
      ? {
          vibrancy: MAC_VIBRANCY,
          visualEffectState: 'active' as const,
          trafficLightPosition: { x: 22, y: 25 },
        }
      : {}),
    ...(process.platform === 'win32' ? { backgroundMaterial: 'acrylic' as const } : {}),
    webPreferences: webPreferences('settings'),
  })

  bindWindow(win, 'settings')
  loadRenderer(win, SETTINGS_PATH, false)
}
