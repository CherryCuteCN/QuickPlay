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
    // The Nuxt UI module builds `pipeline.include` from the regex below, and
    // `[jt]sx?` matches every `.ts` in the repo. That pulled non-template
    // sources — `packages/`, `tests/`, `electron/` — into the scan, and UnoCSS
    // read prose inside doc comments as arbitrary values: an LRC timestamp in
    // `packages/providers/src/music/lyric/formats/lrc.ts` (`[mm:ss.xx]`) became
    // the rule `.[mm\:ss\.xx]{mm:ss.xx;}`, which is not valid CSS and failed the
    // production build at the minify step. The app's own `.ts` files do hold
    // class strings (`useNoticeToast`), so they stay in scope; everything that
    // is not a template goes out.
    pipeline: {
      include: [
        /\.(vue|[jt]sx?|html)($|\?)/,
      ],
      exclude: [
        /[\\/]packages[\\/]/,
        /[\\/]tests[\\/]/,
        /[\\/]electron[\\/]/,
        /[\\/]shared[\\/]/,
        /[\\/]\.output[\\/]/,
        /[\\/]node_modules[\\/]/,
      ],
    },
  },
  outputToCssLayers: true,
})
