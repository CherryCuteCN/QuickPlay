import type { ThemePreference } from './modules/chrome/contract.js'
import type { MediaCommandEvent, MediaState } from './modules/media/contract.js'
import type { QQMusicAuthStatus, QQMusicPlayQuality, QQMusicPlayback, QQMusicPollResult, QQMusicQrImage } from './modules/providers/qqmusic/contract.js'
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
  media: {
    /** Publishes playback state to the OS (Linux MPRIS). */
    sync: (state: MediaState) => void
    /** Controls coming back from the OS media panel. */
    onCommand: (listener: (event: MediaCommandEvent) => void) => () => void
  }
  providers: {
    qqmusic: {
      status: () => Promise<QQMusicAuthStatus>
      start: () => Promise<QQMusicQrImage>
      poll: () => Promise<QQMusicPollResult>
      cancel: () => Promise<void>
      revoke: () => Promise<void>
      /** Resolves a time-limited stream url plus the cover the OS panel needs. */
      play: (songId: string, quality?: QQMusicPlayQuality) => Promise<QQMusicPlayback | null>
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
