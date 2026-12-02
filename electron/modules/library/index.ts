import { installLibrary } from './main.js'

/**
 * Main-process entry point for the library panel.
 *
 * Deliberately main only: the preload half lives in `./preload.js` and is
 * imported by `electron/preload.ts`. Re-exporting both from one file was how
 * `ipcRenderer` ended up bundled into the ESM `main.js`, where it does not exist
 * — Electron's main entry has no `ipcRenderer` export, so the app failed to load
 * before showing a window.
 */
export function installLibraryModule(): void {
  installLibrary()
}
