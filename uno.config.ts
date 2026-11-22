import {
  defineConfig,
  presetWind4,
  transformerDirectives,
  transformerVariantGroup,
} from 'unocss'
// Package `types` re-exports this factory with `export type`. The implementation declaration exports the value.
import { presetNuxtUI } from './node_modules/unocss-nuxt-ui/dist/module.mjs'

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
        /\.(vue|[jt]sx?|html)($|\?)/,
      ],
    },
  },
  outputToCssLayers: true,
})
