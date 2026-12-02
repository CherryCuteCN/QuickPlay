// Baked into the i18n module config (`nuxt.config.ts` reads it), so it is the
// only locale the server can ever render. Client-only state must match it on
// the first pass or hydration reports a content mismatch.
export const DEFAULT_LOCALE = 'zh-CN'

// The cookie @nuxtjs/i18n writes when the locale changes with the `no_prefix`
// strategy, so the choice survives app restarts.
export const LOCALE_COOKIE_KEY = 'quickplay-locale'

export const LANGUAGE_OPTIONS = [
  { code: 'zh-CN', name: '简体中文' },
  { code: 'en', name: 'English' },
] as const

export type LocaleCode = (typeof LANGUAGE_OPTIONS)[number]['code']

export interface LanguageOption {
  code: LocaleCode
  /** Native display name, e.g. "简体中文" or "English". */
  name: string
}

export function isSupportedLocale(value: string | null | undefined): value is LocaleCode {
  return typeof value === 'string' && LANGUAGE_OPTIONS.some(option => option.code === value)
}

function localeFromCookie(): LocaleCode | null {
  const prefix = `${LOCALE_COOKIE_KEY}=`
  const raw = document.cookie.split('; ').find(row => row.startsWith(prefix))
  if (!raw)
    return null
  const value = decodeURIComponent(raw.slice(prefix.length)).replace(/^"|"$/g, '')
  return isSupportedLocale(value) ? value : null
}

/** Locale chosen in settings. localStorage updates other windows; the cookie is the fallback. */
export function readLocaleChoice(): LocaleCode | null {
  if (typeof window === 'undefined')
    return null
  const stored = localStorage.getItem(LOCALE_COOKIE_KEY)
  if (isSupportedLocale(stored))
    return stored
  return localeFromCookie()
}

export function rememberLocaleChoice(code: string): void {
  if (typeof window === 'undefined' || !isSupportedLocale(code))
    return
  localStorage.setItem(LOCALE_COOKIE_KEY, code)
}

export function systemDisplayLocale(languages: readonly string[]): LocaleCode {
  for (const language of languages) {
    const base = language.toLowerCase().split(/[-_]/)[0]
    if (base === 'zh')
      return 'zh-CN'
    if (base === 'en')
      return 'en'
  }
  return 'en'
}
