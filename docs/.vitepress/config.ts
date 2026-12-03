import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { BiDirectionalLinks } from '@nolebase/markdown-it-bi-directional-links'
import { InlineLinkPreviewElementTransform } from '@nolebase/vitepress-plugin-inline-link-preview/markdown-it'
import { calculateSidebar } from '@nolebase/vitepress-plugin-sidebar'
import { defineConfig } from 'vitepress'

const configDir = dirname(fileURLToPath(import.meta.url))
// Markdown sources live next to `.vitepress`. Bi-directional links resolve
// file names against this directory.
const contentDir = resolve(configDir, '..')

// https://vitepress.dev/reference/site-config
export default defineConfig({
  lang: 'en-US',
  title: 'QuickPlay',
  description: 'An open-source desktop music player with synced lyrics.',

  head: [
    ['link', { rel: 'icon', href: '/favicon.ico' }],
    ['link', { rel: 'apple-touch-icon', href: '/brand/icon-light.png' }],
    ['meta', { name: 'theme-color', content: '#181818' }],
  ],

  vite: {
    optimizeDeps: {
      exclude: [
        '@nolebase/vitepress-plugin-enhanced-readabilities/client',
        '@nolebase/vitepress-plugin-inline-link-preview/client',
        '@nolebase/ui',
      ],
    },
    ssr: {
      noExternal: [
        '@nolebase/vitepress-plugin-enhanced-readabilities',
        '@nolebase/vitepress-plugin-inline-link-preview',
        '@nolebase/ui',
      ],
    },
  },

  markdown: {
    config(md) {
      // Obsidian-style `[[page]]` links.
      md.use(BiDirectionalLinks({ dir: contentDir }))
      // Hover previews for every inline link.
      md.use(InlineLinkPreviewElementTransform)
    },
  },

  themeConfig: {
    // https://vitepress.dev/reference/default-theme-config
    logo: {
      light: '/brand/icon-light.png',
      dark: '/brand/icon-dark.png',
      alt: 'QuickPlay',
    },

    nav: [
      { text: 'Home', link: '/' },
      { text: 'Examples', link: '/guide/markdown-examples' },
      { text: 'API', link: '/guide/api-examples' },
    ],

    // Auto-generated from `guide/` by the Nolebase sidebar plugin.
    sidebar: calculateSidebar(['guide']),

    socialLinks: [
      { icon: 'github', link: 'https://github.com/CherryCuteCN/QuickPlay' },
    ],

    outline: {
      level: [2, 3],
      label: 'On this page',
    },

    docFooter: {
      prev: 'Previous page',
      next: 'Next page',
    },

    editLink: {
      pattern: 'https://github.com/CherryCuteCN/QuickPlay/edit/main/docs/:path',
      text: 'Edit this page on GitHub',
    },

    footer: {
      message: 'Released under the Apache License 2.0.',
      copyright: 'Copyright © QuickPlay contributors',
    },

    search: {
      provider: 'local',
    },
  },
})
