export interface QuickPlayDesktop {
  shell: 'main' | 'settings'
  platform: string
  // Main-process theme captured at preload. Live changes go through color mode.
  theme: 'system' | 'light' | 'dark'
  versions: {
    electron: string
    chrome: string
    node: string
  }
  setWindowChrome: (preference: 'system' | 'light' | 'dark') => void
  qqmusic: {
    status: () => Promise<{ signedIn: boolean, nickname: string | null }>
    start: () => Promise<{ imageBase64: string, mimeType: 'image/png' }>
    poll: () => Promise<{ event: 'waiting' | 'scanned' | 'done' | 'expired' | 'refused', nickname: string | null }>
    cancel: () => Promise<void>
    revoke: () => Promise<void>
  }
}

declare global {
  interface Window {
    quickplay: QuickPlayDesktop
  }
}

export {}
