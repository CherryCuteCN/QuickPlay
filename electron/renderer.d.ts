export interface QuickPlayDesktop {
  shell: 'main' | 'settings'
  versions: {
    electron: string
    chrome: string
    node: string
  }
}

declare global {
  interface Window {
    quickplay: QuickPlayDesktop
  }
}

export {}
