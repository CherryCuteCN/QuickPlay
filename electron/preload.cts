import { contextBridge, ipcRenderer } from 'electron'

// Sandboxed preload scripts run as CommonJS. This file is compiled to preload.cjs.
// Keep this flag aligned with SETTINGS_SHELL_ARGUMENT in runtime.ts.
const shell = process.argv.includes('--quickplay-shell=settings') ? 'settings' : 'main'

const api = {
  shell,
  versions: {
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
  },
  // Keep this channel aligned with WINDOW_CHROME_CHANNEL in windows.ts.
  setWindowChrome(preference: 'system' | 'light' | 'dark'): void {
    ipcRenderer.send('quickplay:window-chrome', preference)
  },
}

contextBridge.exposeInMainWorld('quickplay', api)
