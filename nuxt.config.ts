import { fileURLToPath } from 'node:url'

const electronRendererTypes = fileURLToPath(new URL('./electron/renderer.d.ts', import.meta.url))

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: ['@nuxt/ui', 'unocss-nuxt-ui', '@nuxt/icon/module', '@nuxtjs/i18n', '@nuxt/fonts'],
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  ignore: ['electron/**', 'release/**'],
  hooks: {
    'prepare:types'({ references, tsConfig }) {
      references.push({ path: electronRendererTypes })
      tsConfig.exclude ??= []
      if (!tsConfig.exclude.includes('../electron'))
        tsConfig.exclude.push('../electron')
    },
  },
  // Fully static: prerender linked routes and emit only `.output/public`.
  // Applies to both `nuxt build` and `nuxt generate`.
  nitro: {
    preset: 'static',
    prerender: {
      crawlLinks: true,
      failOnError: true,
    },
  },
})
