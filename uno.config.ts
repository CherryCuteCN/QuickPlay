import {
  defineConfig,
  presetWind4,
  transformerDirectives,
  transformerVariantGroup,
} from 'unocss'
import { presetNuxtUI } from 'unocss-nuxt-ui/preset'

export default defineConfig({
  // Project uno.config.ts replaces the generated one, so the Nuxt UI preset must be listed here.
  presets: [
    presetNuxtUI(),
    presetWind4({
      preflights: {
        reset: true,
        theme: 'on-demand',
      },
      dark: {
        dark: '.dark',
        light: '.light',
      },
    }),
  ],
  transformers: [
    transformerDirectives(),
    transformerVariantGroup({ separators: [':'] }),
  ],
  content: {
    pipeline: {
      include: [
        /\.(vue|svelte|[jt]sx|vine.ts|md[cx]?|astro|elm|php|phtml|marko|html)($|\?)/,
        /virtual:nuxt:.+[\\/]ui[\\/].+\.ts($|\?)/,
        /virtual:nuxt:.+%2Fui%2F.+\.ts($|\?)/,
        /(^|[\\/])app\.config\.ts($|\?)/,
      ],
      exclude: [/\.(css|postcss|sass|scss|less|stylus|styl)($|\?)/],
    },
  },
  outputToCssLayers: true,
})
