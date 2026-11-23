import { fileURLToPath } from 'node:url'
import { clientBundleIcons, settingsNav } from './app/utils/settings-nav'
import { COLOR_MODE_STORAGE_KEY, DEFAULT_THEME_PREFERENCE } from './app/utils/theme'

const electronRendererTypes = fileURLToPath(new URL('./electron/renderer.d.ts', import.meta.url))

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: ['@nuxt/ui', 'unocss-nuxt-ui', '@nuxt/icon/module'],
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
      routes: settingsNav.map(item => item.to),
    },
  },
})
