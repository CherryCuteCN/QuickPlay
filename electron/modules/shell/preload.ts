import { SETTINGS_SHELL_ARGUMENT, type DesktopShell } from './contract.js'

export function installShellPreload(): DesktopShell {
  return process.argv.includes(SETTINGS_SHELL_ARGUMENT) ? 'settings' : 'main'
}
