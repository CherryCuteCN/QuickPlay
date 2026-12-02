import { Menu, app, nativeTheme } from 'electron'
import type { ThemePreference } from '../chrome/contract.js'
import { applyThemePreference } from '../chrome/main.js'
import { toggleSearchWindow } from '../windows/search.js'
import { togglePlayerWindow } from '../windows/player.js'
import { toggleLibraryWindow } from '../library/main.js'
import { openSettingsWindow } from '../windows/settings.js'

function themeItem(
  source: ThemePreference,
  value: ThemePreference,
  label: string,
): Electron.MenuItemConstructorOptions {
  return {
    label,
    type: 'checkbox',
    checked: source === value,
    click: () => {
      applyThemePreference(value)
    },
  }
}

// Tray menus are static once attached, so this is rebuilt on every appearance
// change to keep the checkmark on the active mode.
export function buildTrayMenu(): Menu {
  const source = nativeTheme.themeSource

  return Menu.buildFromTemplate([
    {
      label: '打开搜索',
      click: () => {
        toggleSearchWindow()
      },
    },
    {
      label: '打开播放器',
      click: () => {
        togglePlayerWindow()
      },
    },
    {
      label: '打开音乐库',
      click: () => {
        toggleLibraryWindow()
      },
    },
    {
      label: '设置…',
      click: () => {
        openSettingsWindow()
      },
    },
    { type: 'separator' },
    {
      label: '外观',
      submenu: [
        themeItem(source, 'light', '浅色'),
        themeItem(source, 'dark', '深色'),
        { type: 'separator' },
        themeItem(source, 'system', '跟随系统'),
      ],
    },
    { type: 'separator' },
    {
      label: '退出 QuickPlay',
      click: () => {
        app.quit()
      },
    },
  ])
}
