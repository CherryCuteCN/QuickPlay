// Baked into the i18n module config (`nuxt.config.ts` reads it), so it is the
// only locale the server can ever render. Client-only state must match it on
// the first pass or hydration reports a content mismatch.
export const DEFAULT_LOCALE = 'zh-CN'

// The cookie @nuxtjs/i18n writes when the locale changes with the `no_prefix`
// strategy, so the choice survives app restarts.
export const LOCALE_COOKIE_KEY = 'quickplay-locale'

export interface LanguageOption {
  code: string
  /** Native display name, e.g. "简体中文" or "English". */
  name: string
}

export const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { code: 'zh-CN', name: '简体中文' },
  { code: 'en', name: 'English' },
]

export function isSupportedLocale(value: string | null | undefined): value is string {
  return typeof value === 'string' && LANGUAGE_OPTIONS.some(option => option.code === value)
}
