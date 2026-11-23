import type { ThemePreference } from './modules/chrome/contract.js'
import type { QQMusicAuthStatus, QQMusicPollResult, QQMusicQrImage } from './modules/providers/qqmusic/contract.js'
import type { DesktopShell } from './modules/shell/contract.js'
import type { SearchPage, SearchRequest } from '../shared/search.js'
import type { ShortcutId, ShortcutState, ShortcutWriteResult } from '../shared/shortcuts.js'

export interface QuickPlayDesktop {
  shell: DesktopShell
  platform: string
  // Main-process theme captured at preload. Live changes go through color mode.
  theme: ThemePreference
  versions: {
    electron: string
    chrome: string
    node: string
  }
  setWindowChrome: (preference: ThemePreference) => void
  onThemeChanged: (listener: (preference: ThemePreference) => void) => () => void
  providers: {
    qqmusic: {
      status: () => Promise<QQMusicAuthStatus>
      start: () => Promise<QQMusicQrImage>
      poll: () => Promise<QQMusicPollResult>
      cancel: () => Promise<void>
      revoke: () => Promise<void>
    }
  }
  shortcuts: {
    list: () => Promise<ShortcutState>
    set: (id: ShortcutId, accelerator: string | null) => Promise<ShortcutWriteResult>
    reset: (id?: ShortcutId) => Promise<ShortcutState>
    suspend: (paused: boolean) => Promise<void>
  }
  search: {
    query: (request: SearchRequest) => Promise<SearchPage>
    dismiss: () => void
    resize: (height: number) => void
    setComposing: (active: boolean) => void
    onShown: (listener: () => void) => () => void
    onReset: (listener: () => void) => () => void
  }
}

declare global {
  interface Window {
    quickplay: QuickPlayDesktop
  }
}

export {}
