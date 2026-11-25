// Shared by the main process and the sandboxed preload. No Electron or Node imports.

export const SETTINGS_SHELL_ARGUMENT = '--quickplay-shell=settings'
export const SEARCH_SHELL_ARGUMENT = '--quickplay-shell=search'
export const PLAYER_SHELL_ARGUMENT = '--quickplay-shell=player'

export type DesktopShell = 'main' | 'settings' | 'search' | 'player'
