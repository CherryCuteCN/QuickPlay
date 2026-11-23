export const SETTINGS_SHELL_ARGUMENT = '--quickplay-shell=settings'
// Keep these channel names aligned with electron/preload.cts (sandboxed preloads cannot import this file).
export const WINDOW_CHROME_READ = 'quickplay:window-chrome:read'
export const WINDOW_CHROME_WRITE = 'quickplay:window-chrome:write'
export const QQMUSIC_STATUS = 'quickplay:qqmusic:status'
export const QQMUSIC_START = 'quickplay:qqmusic:start'
export const QQMUSIC_POLL = 'quickplay:qqmusic:poll'
export const QQMUSIC_CANCEL = 'quickplay:qqmusic:cancel'
export const QQMUSIC_REVOKE = 'quickplay:qqmusic:revoke'

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const

export type ThemePreference = (typeof THEME_PREFERENCES)[number]

export function isThemePreference(value: unknown): value is ThemePreference {
  return THEME_PREFERENCES.some(preference => preference === value)
}
