export interface QuickPlayDesktop {
  shell: 'main' | 'settings'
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
