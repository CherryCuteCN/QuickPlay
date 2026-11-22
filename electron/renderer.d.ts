export interface QuickPlayDesktop {
  shell: 'main' | 'settings'
  versions: {
    electron: string
    chrome: string
    node: string
  }
  setWindowChrome: (dark: boolean) => void
}

declare global {
  interface Window {
    quickplay: QuickPlayDesktop
  }
}

export {}
