import { ipcRenderer } from 'electron'
import { MEDIA_COMMAND, MEDIA_SYNC } from './contract.js'
import type { MediaCommandEvent, MediaState } from './contract.js'

/**
 * OS media bridge exposed to the renderer.
 *
 * Only Linux needs it: macOS and Windows go through `navigator.mediaSession`,
 * which the player package already drives. Registering the IPC channel on every
 * platform keeps the renderer code branch-free — `sync` is a no-op send when the
 * main process has no service to update.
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
        const record = payload as { command?: unknown, positionMs?: unknown, volume?: unknown }
        if (typeof record.command !== 'string')
          return
        listener({
          command: record.command as MediaCommandEvent['command'],
          ...(typeof record.positionMs === 'number' ? { positionMs: record.positionMs } : {}),
          ...(typeof record.volume === 'number' ? { volume: record.volume } : {}),
        })
      }
      ipcRenderer.on(MEDIA_COMMAND, wrapped)
      return () => {
        ipcRenderer.removeListener(MEDIA_COMMAND, wrapped)
      }
    },
  }
}
