import { SEARCH_SHELL_ARGUMENT, SETTINGS_SHELL_ARGUMENT, type DesktopShell } from './contract.js'

export function installShellPreload(): DesktopShell {
  if (process.argv.includes(SEARCH_SHELL_ARGUMENT))
    return 'search'
  if (process.argv.includes(SETTINGS_SHELL_ARGUMENT))
    return 'settings'
  return 'main'
}
