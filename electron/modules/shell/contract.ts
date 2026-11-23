// Shared by the main process and the sandboxed preload. No Electron or Node imports.

export const SETTINGS_SHELL_ARGUMENT = '--quickplay-shell=settings'

export type DesktopShell = 'main' | 'settings'
