import { computed } from 'vue'
import { useData } from 'vitepress'

/**
 * Footer copy, keyed by VitePress locale index (`root` for the default
 * locale). Link paths are locale-relative; `SiteFooter.vue` prefixes them with
 * the active locale root.
 */
export interface FooterStrings {
  language: string
  site: string
  social: string
  siteLinks: { label: string, path: string }[]
  socialLinks: { label: string, href: string }[]
  switchToLight: string
  switchToDark: string
  light: string
  dark: string
  license: string
  /** `{year}` is replaced with the current year at render time. */
  copyright: string
  authorHomeLabel: string
  productHomeLabel: string
}

const footerStrings: Record<string, FooterStrings> = {
  root: {
    language: 'Language',
    site: 'Site',
    social: 'Social',
    siteLinks: [
      { label: 'Home', path: '/' },
      { label: 'Guide', path: '/guide/' },
      { label: 'Plugins', path: '/plugins/' },
      { label: 'Development', path: '/development/' },
    ],
    socialLinks: [
      { label: 'GitHub', href: 'https://github.com/CherryCuteCN/QuickPlay' },
      { label: 'Bilibili', href: 'https://space.bilibili.com/1486590453' },
    ],
    switchToLight: 'Switch to light theme',
    switchToDark: 'Switch to dark theme',
    light: 'Light',
    dark: 'Dark',
    license: 'Apache-2.0 License',
    copyright: '© {year} Cherry Fu and contributors',
    authorHomeLabel: 'CherryCuteCN home',
    productHomeLabel: 'QuickPlay home',
  },
  zh: {
    language: '语言',
    site: '站点',
    social: '社交',
    siteLinks: [
      { label: '首页', path: '/' },
      { label: '指南', path: '/guide/' },
      { label: '插件', path: '/plugins/' },
      { label: '开发', path: '/development/' },
    ],
    socialLinks: [
      { label: 'GitHub', href: 'https://github.com/CherryCuteCN/QuickPlay' },
      { label: '哔哩哔哩', href: 'https://space.bilibili.com/1486590453' },
    ],
    switchToLight: '切换到浅色主题',
    switchToDark: '切换到深色主题',
    light: '浅色',
    dark: '深色',
    license: 'Apache-2.0 许可证',
    copyright: '© {year} Cherry Fu 及贡献者',
    authorHomeLabel: 'CherryCuteCN 主页',
    productHomeLabel: 'QuickPlay 主页',
  },
}

export function useFooterStrings() {
  const { localeIndex } = useData()
  return computed(() => footerStrings[localeIndex.value] ?? footerStrings.root)
}
