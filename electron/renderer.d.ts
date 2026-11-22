export interface QuickPlayDesktop {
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
