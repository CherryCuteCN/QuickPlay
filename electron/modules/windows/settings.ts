import { BrowserWindow } from 'electron'
import { settingsWindowChrome } from '../chrome/main.js'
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

  const win = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 920,
    minHeight: 640,
    show: false,
    title: '设置',
    ...settingsWindowChrome(),
    webPreferences: webPreferences('settings'),
  })

  bindWindow(win, 'settings')
  loadRenderer(win, SETTINGS_PATH, false)
}
