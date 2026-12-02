import { contextBridge } from 'electron'
import { installChromePreload } from './modules/chrome/preload.js'
import { installMediaPreload } from './modules/media/preload.js'
import { installLyricsPreload } from './modules/lyrics/preload.js'
import { installLibraryPreload } from './modules/library/preload.js'
import { installNotifyPreload } from './modules/notify/preload.js'
import { installPlayerPreload } from './modules/player/preload.js'
import { installProvidersPreload, installLyricBridgePreload } from './modules/providers/preload.js'
import { installShellPreload } from './modules/shell/preload.js'
import { installSearchPreload } from './modules/search/preload.js'
import { installShortcutsPreload } from './modules/shortcuts/preload.js'
import type { QuickPlayDesktop } from './renderer.js'

// Sandboxed preload scripts run as CommonJS. esbuild compiles this file to preload.cjs.
const chrome = installChromePreload()

const api = {
  shell: installShellPreload(),
  platform: process.platform,
  theme: chrome.theme,
  versions: {
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
  },
  setWindowChrome: chrome.setWindowChrome,
  onThemeChanged: chrome.onThemeChanged,
  media: installMediaPreload(),
  providers: installProvidersPreload(),
  lyric: installLyricBridgePreload(),
  shortcuts: installShortcutsPreload(),
  search: installSearchPreload(),
  player: installPlayerPreload(),
  lyrics: installLyricsPreload(),
  library: installLibraryPreload(),
  notify: installNotifyPreload(),
} satisfies QuickPlayDesktop

contextBridge.exposeInMainWorld('quickplay', api)
