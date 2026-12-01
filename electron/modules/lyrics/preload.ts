import { ipcRenderer } from 'electron'
import { isLyricInk, type LyricRect } from '../../../shared/lyric-ink.js'
import { isLyricClock, isLyricWindowState, type LyricClock, type LyricWindowState } from '../../../shared/lyrics.js'
import {
  LYRICS_CLOCK,
  LYRICS_HOVER,
  LYRICS_FONT,
  LYRICS_HIDDEN,
  LYRICS_HIDE,
  LYRICS_INK,
  LYRICS_LOCK,
  LYRICS_PROBE,
  LYRICS_READY,
  LYRICS_SHOWN,
  LYRICS_STATE,
  LYRICS_SYNC,
  LYRICS_TOGGLE,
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
 * The lyrics overlay bridge.
 *
 * `toggle` and `clock` are sent by the capsule. The rest runs inside the
 * overlay: `ready` announces that its handlers exist, because a message sent
 * to a page that is still hydrating is dropped with no error.
 */
export function installLyricsPreload(): {
  toggle: () => void
  hide: () => void
  ready: () => void
  /** Asks the main process to push the current open/lock/size state. */
  sync: () => void
  lock: (locked: boolean) => void
  setFont: (size: number) => void
  clock: (clock: LyricClock) => void
  onShown: (listener: () => void) => () => void
  onHidden: (listener: () => void) => () => void
  onState: (listener: (state: LyricWindowState) => void) => () => void
  onClock: (listener: (clock: LyricClock) => void) => () => void
  /** Overlay only: the pointer entered or left the card. */
  onHover: (listener: (hot: boolean) => void) => () => void
  /**
   * Overlay only: where to read the backdrop, in window CSS pixels.
   * Gaps around the glyphs, never the glyphs — a capture includes the words.
   */
  backdrop: (areas: LyricRect[]) => void
  /** Overlay only: luminance of those gaps, 0..1. */
  onInk: (listener: (luminance: number) => void) => () => void
} {
  return {
    toggle(): void {
      ipcRenderer.send(LYRICS_TOGGLE)
    },
    hide(): void {
      ipcRenderer.send(LYRICS_HIDE)
    },
    ready(): void {
      ipcRenderer.send(LYRICS_READY)
    },
    sync(): void {
      ipcRenderer.send(LYRICS_SYNC)
    },
    lock(locked: boolean): void {
      ipcRenderer.send(LYRICS_LOCK, locked)
    },
    setFont(size: number): void {
      ipcRenderer.send(LYRICS_FONT, size)
    },
    clock(clock: LyricClock): void {
      ipcRenderer.send(LYRICS_CLOCK, clock)
    },
    onShown(listener: () => void): () => void {
      return subscribe(LYRICS_SHOWN, listener)
    },
    onHidden(listener: () => void): () => void {
      return subscribe(LYRICS_HIDDEN, listener)
    },
    onState(listener: (state: LyricWindowState) => void): () => void {
      const wrapped = (_event: unknown, raw: unknown): void => {
        if (!isLyricWindowState(raw))
          return
        listener({ ...raw, fontSize: raw.fontSize })
      }
      ipcRenderer.on(LYRICS_STATE, wrapped)
      return () => {
        ipcRenderer.removeListener(LYRICS_STATE, wrapped)
      }
    },
    onClock(listener: (clock: LyricClock) => void): () => void {
      const wrapped = (_event: unknown, raw: unknown): void => {
        if (!isLyricClock(raw))
          return
        listener(raw)
      }
      ipcRenderer.on(LYRICS_CLOCK, wrapped)
      return () => {
        ipcRenderer.removeListener(LYRICS_CLOCK, wrapped)
      }
    },
    onHover(listener: (hot: boolean) => void): () => void {
      const wrapped = (_event: unknown, raw: unknown): void => {
        if (typeof raw !== 'boolean')
          return
        listener(raw)
      }
      ipcRenderer.on(LYRICS_HOVER, wrapped)
      return () => {
        ipcRenderer.removeListener(LYRICS_HOVER, wrapped)
      }
    },
    backdrop(areas: LyricRect[]): void {
      ipcRenderer.send(LYRICS_PROBE, areas)
    },
    onInk(listener: (luminance: number) => void): () => void {
      const wrapped = (_event: unknown, raw: unknown): void => {
        if (!isLyricInk(raw))
          return
        listener(raw.luminance)
      }
      ipcRenderer.on(LYRICS_INK, wrapped)
      return () => {
        ipcRenderer.removeListener(LYRICS_INK, wrapped)
      }
    },
  }
}
