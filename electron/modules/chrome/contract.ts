// Shared by the main process and the sandboxed preload. No Electron or Node imports.

export const WINDOW_CHROME_READ = 'quickplay:window-chrome:read'
export const WINDOW_CHROME_WRITE = 'quickplay:window-chrome:write'
export const WINDOW_CHROME_CHANGED = 'quickplay:window-chrome:changed'

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const

export type ThemePreference = (typeof THEME_PREFERENCES)[number]

export function isThemePreference(value: unknown): value is ThemePreference {
  return THEME_PREFERENCES.some(preference => preference === value)
}
