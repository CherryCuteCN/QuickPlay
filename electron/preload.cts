import { contextBridge, ipcRenderer } from 'electron'

// Sandboxed preload scripts run as CommonJS. This file is compiled to preload.cjs.
// Keep these literals aligned with electron/shared.ts and app/utils/theme.ts.
const SETTINGS_SHELL_ARGUMENT = '--quickplay-shell=settings'
const WINDOW_CHROME_READ = 'quickplay:window-chrome:read'
const WINDOW_CHROME_WRITE = 'quickplay:window-chrome:write'
const QQMUSIC_STATUS = 'quickplay:qqmusic:status'
const QQMUSIC_START = 'quickplay:qqmusic:start'
const QQMUSIC_POLL = 'quickplay:qqmusic:poll'
const QQMUSIC_CANCEL = 'quickplay:qqmusic:cancel'
const QQMUSIC_REVOKE = 'quickplay:qqmusic:revoke'
const COLOR_MODE_STORAGE_KEY = 'quickplay-color-mode'

const shell = process.argv.includes(SETTINGS_SHELL_ARGUMENT) ? 'settings' : 'main'

function readTheme(): 'system' | 'light' | 'dark' {
  const value: unknown = ipcRenderer.sendSync(WINDOW_CHROME_READ)
  if (value === 'light' || value === 'dark' || value === 'system')
    return value
  return 'system'
}

const theme = readTheme()

// Color mode's inline script reads localStorage before any page script.
// Seed it from the main process so native chrome and the document class match.
try {
  localStorage.setItem(COLOR_MODE_STORAGE_KEY, theme)
}
catch {
  // The page plugin still applies `theme` before the window is shown.
}

const api = {
  shell,
  platform: process.platform,
  theme,
  versions: {
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
  },
  setWindowChrome(preference: 'system' | 'light' | 'dark'): void {
    ipcRenderer.send(WINDOW_CHROME_WRITE, preference)
  },
  qqmusic: {
    status(): Promise<{ signedIn: boolean, nickname: string | null }> {
      return ipcRenderer.invoke(QQMUSIC_STATUS)
    },
    start(): Promise<{ imageBase64: string, mimeType: 'image/png' }> {
      return ipcRenderer.invoke(QQMUSIC_START)
    },
    poll(): Promise<{ event: 'waiting' | 'scanned' | 'done' | 'expired' | 'refused', nickname: string | null }> {
      return ipcRenderer.invoke(QQMUSIC_POLL)
    },
    cancel(): Promise<void> {
      return ipcRenderer.invoke(QQMUSIC_CANCEL)
    },
    revoke(): Promise<void> {
      return ipcRenderer.invoke(QQMUSIC_REVOKE)
    },
  },
}

contextBridge.exposeInMainWorld('quickplay', api)
