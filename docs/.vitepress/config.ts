import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { BiDirectionalLinks } from '@nolebase/markdown-it-bi-directional-links'
import { InlineLinkPreviewElementTransform } from '@nolebase/vitepress-plugin-inline-link-preview/markdown-it'
import { calculateSidebar } from '@nolebase/vitepress-plugin-sidebar'
import UnoCSS from 'unocss/vite'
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

  // https://vitepress.dev/guide/i18n
  // English lives at the site root, Chinese under `/zh/`. Each entry layers
  // over the root config, so shared chrome (logo, social links, search) is
  // declared once in `themeConfig` below. The default theme renders the
  // locale menu in the navigation bar as soon as more than one entry exists.
  locales: {
    root: {
      label: 'English',
      lang: 'en-US',
    },
    zh: {
      label: '简体中文',
      lang: 'zh-CN',
      link: '/zh/',
      description: '一个开源桌面音乐播放器，支持同步歌词。',
      markdown: {
        container: {
          infoLabel: '信息',
          noteLabel: '笔记',
          tipLabel: '提示',
          warningLabel: '警告',
          dangerLabel: '危险',
          importantLabel: '重要',
          cautionLabel: '注意',
          detailsLabel: '详细信息',
        },
        codeCopyButton: {
          tooltipText: '复制代码',
          copiedText: '已复制',
        },
      },
      themeConfig: {
        nav: [
          { text: '首页', link: '/zh/' },
          { text: '示例', link: '/zh/guide/markdown-examples' },
          { text: 'API', link: '/zh/guide/api-examples' },
        ],
        // `base` strips the `zh` segment from the generated links so the
        // Chinese tree mirrors the English one without an extra "zh" group.
        sidebar: calculateSidebar(['zh/guide'], 'zh'),
        outline: {
          level: [2, 3],
          label: '本页目录',
        },
        docFooter: {
          prev: '上一页',
          next: '下一页',
        },
        editLink: {
          text: '在 GitHub 上编辑此页',
        },
        // Accessibility labels kept in sync with the Chinese UI; the English
        // locale falls back to the default theme's text.
        langMenuLabel: '切换语言',
        navMenuLabel: '主导航',
        mobileMenuLabel: '菜单',
        sidebarMenuLabel: '菜单',
        extraMenuLabel: '更多选项',
        returnToTopLabel: '回到顶部',
        darkModeSwitchLabel: '切换深色模式',
        skipToContentLabel: '跳到主要内容',
      },
    },
  },

  vite: {
    plugins: [
      // UnoCSS reads `uno.config.ts` from the site root and exposes the
      // `uno.css` virtual module imported by the theme.
      UnoCSS(),
    ],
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
      {
        // VitePress ships no Bilibili icon, so use a custom one.
        icon: {
          svg: '<svg role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><title>Bilibili</title><path fill="currentColor" d="M17.813 4.653h.854c1.51.054 2.769.578 3.773 1.574 1.004.995 1.524 2.249 1.56 3.76v7.36c-.036 1.51-.556 2.769-1.56 3.773s-2.262 1.524-3.773 1.56H5.333c-1.51-.036-2.769-.556-3.773-1.56S.036 18.858 0 17.347v-7.36c.036-1.511.556-2.765 1.56-3.76 1.004-.996 2.262-1.52 3.773-1.574h.774l-1.174-1.12a1.234 1.234 0 0 1-.373-.906c0-.356.124-.658.373-.907l.027-.027c.267-.249.573-.373.92-.373.347 0 .653.124.92.373L9.653 4.44c.071.071.134.142.187.213h4.267a.836.836 0 0 1 .16-.213l2.853-2.747c.267-.249.573-.373.92-.373.347 0 .662.151.929.4.267.249.391.551.391.907 0 .355-.124.657-.373.906zM5.333 7.24c-.746.018-1.373.276-1.88.773-.506.498-.769 1.13-.786 1.894v7.52c.017.764.28 1.395.786 1.893.507.498 1.134.756 1.88.773h13.334c.746-.017 1.373-.275 1.88-.773.506-.498.769-1.129.786-1.893v-7.52c-.017-.765-.28-1.396-.786-1.894-.507-.497-1.134-.755-1.88-.773zM8 11.107c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c0-.373.129-.689.386-.947.258-.257.574-.386.947-.386zm8 0c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c.017-.391.15-.711.4-.96.249-.249.56-.373.933-.373z"/></svg>',
        },
        link: 'https://space.bilibili.com/1486590453',
        ariaLabel: 'Bilibili',
      },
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

    // Accessible name of the navigation-bar locale menu.
    langMenuLabel: 'Change language',

    // The site footer is a custom component (see `theme/components/SiteFooter.vue`),
    // so `themeConfig.footer` stays unset to avoid rendering two footers.

    search: {
      provider: 'local',
      options: {
        // Only the non-root locale needs overrides; the defaults are English.
        locales: {
          zh: {
            translations: {
              button: {
                buttonText: '搜索',
                buttonAriaLabel: '搜索',
              },
              modal: {
                displayDetails: '显示详细列表',
                resetButtonTitle: '重置搜索',
                backButtonTitle: '关闭搜索',
                noResultsText: '没有找到与以下内容相关的结果：',
                footer: {
                  selectText: '选择',
                  selectKeyAriaLabel: '回车',
                  navigateText: '切换',
                  navigateUpKeyAriaLabel: '上箭头',
                  navigateDownKeyAriaLabel: '下箭头',
                  closeText: '关闭',
                  closeKeyAriaLabel: 'ESC',
                },
              },
            },
          },
        },
      },
    },
  },
})
