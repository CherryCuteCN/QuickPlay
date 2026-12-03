import { defineConfig, presetWind4, transformerDirectives } from 'unocss'

export default defineConfig({
  presets: [
    // Tailwind CSS 4 compatible preset: utilities, theme variables, and the
    // Preflight reset the documentation pages rely on.
    presetWind4({
      preflights: {
        reset: true,
        theme: 'on-demand',
      },
    }),
  ],
  transformers: [
    // Enables `@apply` and `--uno:` directives inside `<style>` blocks.
    transformerDirectives(),
  ],
  content: {
    pipeline: {
      // Markdown pages hold utility classes too, so scan them alongside
      // Vue and TypeScript sources.
      include: [/\.(vue|[jt]sx?|md|html)($|\?)/],
      exclude: [
        /[\\/]\.vitepress[\\/]cache[\\/]/,
        /[\\/]\.vitepress[\\/]dist[\\/]/,
        /[\\/]node_modules[\\/]/,
      ],
    },
  },
})
