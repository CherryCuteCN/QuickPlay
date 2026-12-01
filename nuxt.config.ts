import { fileURLToPath } from 'node:url'
import { clientBundleIcons, settingsNav } from './app/utils/settings-nav'
import { COLOR_MODE_STORAGE_KEY, DEFAULT_THEME_PREFERENCE } from './app/utils/theme'
import { DEFAULT_LOCALE, LANGUAGE_OPTIONS, LOCALE_COOKIE_KEY } from './app/utils/i18n'

const electronRendererTypes = fileURLToPath(new URL('./electron/renderer.d.ts', import.meta.url))

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  devtools: { enabled: false },
  modules: ['@nuxt/ui', 'unocss-nuxt-ui', '@nuxt/icon/module', '@nuxtjs/i18n'],
  ui: {
    fonts: false,
    experimental: {
      componentDetection: true,
    },
  },
  colorMode: {
    preference: DEFAULT_THEME_PREFERENCE,
    fallback: 'light',
    storageKey: COLOR_MODE_STORAGE_KEY,
  },
  css: ['~/assets/css/font.css'],
  i18n: {
    // Desktop renderer: one set of prerendered routes, locale picked client-side.
    // `no_prefix` keeps every URL unchanged (the Electron shell links to
    // `/settings/*` paths directly), so switching languages must not rename routes.
    strategy: 'no_prefix',
    defaultLocale: DEFAULT_LOCALE,
    locales: LANGUAGE_OPTIONS.map(option => ({
      code: option.code,
      language: option.code === 'zh-CN' ? 'zh-CN' : 'en-US',
      name: option.name,
      file: `${option.code}.json`,
    })),
    // Persist the choice in a cookie (`setLocale` writes it) instead of
    // redirecting, which is impossible with `no_prefix` anyway.
    detectBrowserLanguage: {
      useCookie: true,
      cookieKey: LOCALE_COOKIE_KEY,
      fallbackLocale: DEFAULT_LOCALE,
      redirectOn: 'root',
    },
  },
  icon: {
    // The packaged app serves a Content-Security-Policy with `connect-src 'self'`,
    // so the runtime Iconify API is unreachable. Turn the fallback off instead of
    // letting an unbundled icon fail silently in a packaged build.
    fallbackToApi: false,
    clientBundle: {
      icons: clientBundleIcons(),
    },
  },
  compatibilityDate: '2025-07-15',
  ignore: ['electron/**', 'packages/**', 'release/**'],
  hooks: {
    'prepare:types'({ references, tsConfig }) {
      references.push({ path: electronRendererTypes })
      tsConfig.exclude ??= []
      for (const exclude of ['../electron', '../packages']) {
        if (!tsConfig.exclude.includes(exclude))
          tsConfig.exclude.push(exclude)
      }
    },
  },
  // Fully static: prerender linked routes and emit only `.output/public`.
  // Applies to both `nuxt build` and `nuxt generate`.
  nitro: {
    preset: 'static',
    prerender: {
      crawlLinks: true,
      failOnError: true,
      routes: [...settingsNav.map(item => item.to), '/search', '/player', '/lyrics'],
    },
  },
})
