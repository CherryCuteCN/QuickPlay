import { contextBridge } from 'electron'

// Sandboxed preload scripts run as CommonJS. This file is compiled to preload.cjs.
const api = {
  versions: {
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
  },
}

contextBridge.exposeInMainWorld('quickplay', api)
