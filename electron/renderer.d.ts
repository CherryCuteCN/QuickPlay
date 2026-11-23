import type { ThemePreference } from './modules/chrome/contract.js'
import type { QQMusicAuthStatus, QQMusicPollResult, QQMusicQrImage } from './modules/providers/qqmusic/contract.js'
import type { DesktopShell } from './modules/shell/contract.js'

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
  providers: {
    qqmusic: {
      status: () => Promise<QQMusicAuthStatus>
      start: () => Promise<QQMusicQrImage>
      poll: () => Promise<QQMusicPollResult>
      cancel: () => Promise<void>
      revoke: () => Promise<void>
    }
  }
}

declare global {
  interface Window {
    quickplay: QuickPlayDesktop
  }
}

export {}
