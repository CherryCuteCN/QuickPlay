import { LIBRARY_SHELL_ARGUMENT, LYRICS_SHELL_ARGUMENT, ONBOARDING_SHELL_ARGUMENT, PLAYER_SHELL_ARGUMENT, SEARCH_SHELL_ARGUMENT, SETTINGS_SHELL_ARGUMENT, type DesktopShell } from './contract.js'

export function installShellPreload(): DesktopShell {
  if (process.argv.includes(ONBOARDING_SHELL_ARGUMENT))
    return 'onboarding'
  if (process.argv.includes(LIBRARY_SHELL_ARGUMENT))
    return 'library'
  if (process.argv.includes(LYRICS_SHELL_ARGUMENT))
    return 'lyrics'
  if (process.argv.includes(PLAYER_SHELL_ARGUMENT))
    return 'player'
  if (process.argv.includes(SEARCH_SHELL_ARGUMENT))
    return 'search'
  if (process.argv.includes(SETTINGS_SHELL_ARGUMENT))
    return 'settings'
  return 'main'
}
