export const COLOR_MODE_STORAGE_KEY = 'quickplay-color-mode'

export type ThemePreference = 'system' | 'light' | 'dark'

export function toThemePreference(value: string | null | undefined): ThemePreference {
  if (value === 'light' || value === 'dark' || value === 'system')
    return value
  return 'system'
}
