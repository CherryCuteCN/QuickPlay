import type { Theme as ThemeConfig } from 'vitepress'

// Imported first: the UnoCSS Preflight reset must land before the VitePress
// theme stylesheets so the default theme keeps overriding it.
import 'uno.css'

import { h } from 'vue'

import {
  NolebaseEnhancedReadabilitiesMenu,
  NolebaseEnhancedReadabilitiesScreenMenu,
} from '@nolebase/vitepress-plugin-enhanced-readabilities/client'
import { NolebaseInlineLinkPreviewPlugin } from '@nolebase/vitepress-plugin-inline-link-preview/client'
import DefaultTheme from 'vitepress/theme'

import '@nolebase/vitepress-plugin-enhanced-readabilities/client/style.css'
import '@nolebase/vitepress-plugin-inline-link-preview/client/style.css'
import '@nolebase/vitepress-plugin-enhanced-mark/client/style.css'

import SiteFooter from './components/SiteFooter.vue'

import './styles/vars.css'
import './styles/main.css'

export const Theme: ThemeConfig = {
  extends: DefaultTheme,
  Layout: () => {
    return h(DefaultTheme.Layout, null, {
      // Reading width and spotlight controls in the desktop navigation bar.
      'nav-bar-content-after': () => h(NolebaseEnhancedReadabilitiesMenu),
      // The same controls, condensed, for narrow screens.
      'nav-screen-content-after': () => h(NolebaseEnhancedReadabilitiesScreenMenu),
      // Brand lockup, links, appearance switch, and copyright. Rendered on
      // landing pages only; article pages opt in with `footer: true`.
      'layout-bottom': () => h(SiteFooter),
    })
  },
  enhanceApp({ app }) {
    app.use(NolebaseInlineLinkPreviewPlugin)
  },
}

export default Theme
