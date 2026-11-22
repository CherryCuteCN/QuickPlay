import { fileURLToPath } from 'node:url'

const electronRendererTypes = fileURLToPath(new URL('./electron/renderer.d.ts', import.meta.url))

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: ['@nuxt/ui', 'unocss-nuxt-ui', '@nuxt/icon/module', '@nuxtjs/i18n', '@nuxt/fonts'],
  css: ['~/assets/css/font.css'],
  icon: {
    clientBundle: {
      icons: [
        'lucide:palette',
        'lucide:blocks',
        'lucide:info',
        'lucide:sun',
        'lucide:moon',
        'lucide:monitor',
        'lucide:check',
        'lucide:play',
      ],
    },
  },
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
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
      routes: ['/settings/appearance', '/settings/providers', '/settings/about'],
    },
  },
})
