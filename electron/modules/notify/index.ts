import { installNotifications } from './main.js'

/**
 * Main-process entry point for now-playing notifications.
 *
 * The preload half lives in `./preload.js` and is imported by `electron/preload.ts`.
 * Re-exporting both from one file is how `ipcRenderer` — which the ESM main
 * bundle cannot resolve — ended up in `main.js`.
 */
export function installNotifyModule(): void {
  installNotifications()
}
