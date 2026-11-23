export const COLOR_MODE_STORAGE_KEY = 'quickplay-color-mode'

// Baked into every prerendered page (`nuxt.config.ts` reads it), so it is the only
// selection the server can ever render. Client-only state must match it on the
// first pass or hydration reports an attribute mismatch.
export const DEFAULT_THEME_PREFERENCE = 'system'

export type ThemePreference = 'system' | 'light' | 'dark'

export function toThemePreference(value: string | null | undefined): ThemePreference {
  if (value === 'light' || value === 'dark' || value === 'system')
    return value
  return DEFAULT_THEME_PREFERENCE
}

export interface ThemeOption {
  label: string
  value: ThemePreference
  icon: string
}

export const THEME_OPTIONS: readonly ThemeOption[] = [
  { label: '浅色', value: 'light', icon: 'i-lucide-sun' },
  { label: '深色', value: 'dark', icon: 'i-lucide-moon' },
  { label: '跟随系统', value: 'system', icon: 'i-lucide-sun-moon' },
]
