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
}

declare global {
  interface Window {
    quickplay: QuickPlayDesktop
  }
}

export {}
