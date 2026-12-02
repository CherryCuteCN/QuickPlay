import { ipcRenderer } from 'electron'
import { MEDIA_COMMAND, MEDIA_SYNC } from './contract.js'
import type { MediaCommandEvent, MediaMode, MediaState } from './contract.js'

/**
 * Playback bridge exposed to the renderer.
 *
 * Two consumers, one channel: the Linux MPRIS service (macOS and Windows go
 * through `navigator.mediaSession` for the OS panel instead), and the tray
 * menu's transport rows, which exist on every platform. The renderer stays
 * branch-free — `sync` costs one small IPC message either way.
 */
export function installMediaPreload(): {
  sync: (state: MediaState) => void
  onCommand: (listener: (event: MediaCommandEvent) => void) => () => void
} {
  return {
    sync(state: MediaState): void {
      ipcRenderer.send(MEDIA_SYNC, state)
    },
    onCommand(listener: (event: MediaCommandEvent) => void): () => void {
      const wrapped = (_event: unknown, payload: unknown): void => {
        if (!payload || typeof payload !== 'object')
          return
        const record = payload as { command?: unknown, positionMs?: unknown, volume?: unknown, mode?: unknown }
        if (typeof record.command !== 'string')
          return
        listener({
          command: record.command as MediaCommandEvent['command'],
          ...(typeof record.positionMs === 'number' ? { positionMs: record.positionMs } : {}),
          ...(typeof record.volume === 'number' ? { volume: record.volume } : {}),
          ...(typeof record.mode === 'string' ? { mode: record.mode as MediaMode } : {}),
        })
      }
      ipcRenderer.on(MEDIA_COMMAND, wrapped)
      return () => {
        ipcRenderer.removeListener(MEDIA_COMMAND, wrapped)
      }
    },
  }
}
