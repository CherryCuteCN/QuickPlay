import { app, Menu } from 'electron'
import { openSettingsWindow } from '../windows/settings.js'

export const OPEN_SETTINGS_ARGUMENT = '--open-settings'

export function wantsSettings(argv: readonly string[]): boolean {
  return argv.includes(OPEN_SETTINGS_ARGUMENT)
}

function quoteArg(value: string): string {
  if (!/[\s"]/.test(value))
    return value
  return `"${value.replaceAll('"', '\\"')}"`
}

function windowsTaskArguments(): string {
  if (app.isPackaged)
    return OPEN_SETTINGS_ARGUMENT
  return `${quoteArg(app.getAppPath())} ${OPEN_SETTINGS_ARGUMENT}`
}

function installMacMenu(): void {
  const menu = Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        {
          label: '设置…',
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            openSettingsWindow()
          },
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ])
  Menu.setApplicationMenu(menu)
}

function installWindowsTaskbar(): void {
  Menu.setApplicationMenu(null)
  app.setUserTasks([
    {
      program: process.execPath,
      arguments: windowsTaskArguments(),
      iconPath: process.execPath,
      iconIndex: 0,
      title: '设置',
      description: '打开设置',
    },
  ])
}

function installFallbackMenu(): void {
  const menu = Menu.buildFromTemplate([
    {
      label: 'QuickPlay',
      submenu: [
        {
          label: '设置…',
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            openSettingsWindow()
          },
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
  ])
  Menu.setApplicationMenu(menu)
}

export function installShell(): void {
  if (process.platform === 'darwin') {
    installMacMenu()
    return
  }
  if (process.platform === 'win32') {
    installWindowsTaskbar()
    return
  }
  installFallbackMenu()
}
