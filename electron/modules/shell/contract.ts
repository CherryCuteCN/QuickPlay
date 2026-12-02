// Shared by the main process and the sandboxed preload. No Electron or Node imports.

export const SETTINGS_SHELL_ARGUMENT = '--quickplay-shell=settings'
export const SEARCH_SHELL_ARGUMENT = '--quickplay-shell=search'
export const PLAYER_SHELL_ARGUMENT = '--quickplay-shell=player'
export const LYRICS_SHELL_ARGUMENT = '--quickplay-shell=lyrics'
export const LIBRARY_SHELL_ARGUMENT = '--quickplay-shell=library'

export const ONBOARDING_SHELL_ARGUMENT = '--quickplay-shell=onboarding'

export type DesktopShell = 'main' | 'settings' | 'search' | 'player' | 'lyrics' | 'library' | 'onboarding'
