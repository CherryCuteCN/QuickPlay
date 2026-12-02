import { ipcRenderer } from 'electron'
import type { PlayPayload } from '../../../shared/player.js'
import {
  PLAYER_FOLLOW,
  PLAYER_HIDE,
  PLAYER_HIDDEN,
  PLAYER_PLAY,
  PLAYER_READY,
  PLAYER_RESIZE,
  PLAYER_SHOWN,
  PLAYER_TRACK,
} from './contract.js'

function subscribe(channel: string, listener: () => void): () => void {
  const wrapped = (): void => {
    listener()
  }
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.removeListener(channel, wrapped)
  }
}

/**
 * The player capsule bridge.
 *
 * `play` is sent by any window that has a song (the palette) and only changes
 * what is playing — the capsule stays hidden until its shortcut or the tray menu
 * asks for it, so picking a track never yanks a panel over the screen. The rest
 * only runs inside the capsule: `ready` announces that its handlers exist,
 * because a message sent to a page that is still hydrating is dropped with no
 * error.
 */
export function installPlayerPreload(): {
  play: (payload: PlayPayload) => void
  hide: () => void
  ready: () => void
  resize: (height: number) => void
  follow: (payload: PlayPayload) => void
  onTrack: (listener: (payload: PlayPayload) => void) => () => void
  onShown: (listener: () => void) => () => void
  onHidden: (listener: () => void) => () => void
} {
  return {
    play(payload: PlayPayload): void {
      ipcRenderer.send(PLAYER_PLAY, payload)
    },
    hide(): void {
      ipcRenderer.send(PLAYER_HIDE)
    },
    ready(): void {
      ipcRenderer.send(PLAYER_READY)
    },
    resize(height: number): void {
      ipcRenderer.send(PLAYER_RESIZE, height)
    },
    follow(payload: PlayPayload): void {
      ipcRenderer.send(PLAYER_FOLLOW, payload)
    },
    onTrack(listener: (payload: PlayPayload) => void): () => void {
      const wrapped = (_event: unknown, payload: unknown): void => {
        if (!payload || typeof payload !== 'object')
          return
        listener(payload as PlayPayload)
      }
      ipcRenderer.on(PLAYER_TRACK, wrapped)
      return () => {
        ipcRenderer.removeListener(PLAYER_TRACK, wrapped)
      }
    },
    onShown(listener: () => void): () => void {
      return subscribe(PLAYER_SHOWN, listener)
    },
    onHidden(listener: () => void): () => void {
      return subscribe(PLAYER_HIDDEN, listener)
    },
  }
}
