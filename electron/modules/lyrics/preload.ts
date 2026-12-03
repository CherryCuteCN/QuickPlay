import { ipcRenderer } from 'electron'
import {
  isLyricClock,
  isLyricWindowState,
  type LyricClock,
  type LyricDisplayOptions,
  type LyricFaceFile,
  type LyricFacePick,
  type LyricWindowState,
} from '../../../shared/lyrics.js'
import {
  LYRICS_CLOCK,
  LYRICS_DISPLAY,
  LYRICS_FACE,
  LYRICS_FACE_CHANGED,
  LYRICS_FACE_CLEAR,
  LYRICS_FACE_LOAD,
  LYRICS_FACE_PICK,
  LYRICS_HOVER,
  LYRICS_FONT,
  LYRICS_HIDDEN,
  LYRICS_HIDE,
  LYRICS_LOCK,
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
  /** Asks the main process to push the current open/lock/size/face state. */
  sync: () => void
  lock: (locked: boolean) => void
  setFont: (size: number) => void
  setDisplay: (option: keyof LyricDisplayOptions, enabled: boolean) => void
  /** Sets the lyric face; an empty string restores the app's own face. */
  setFace: (family: string) => void
  /** Opens a native font picker; the adopted file's name comes back, or null. */
  pickFace: () => Promise<LyricFacePick>
  /** Drops the stored font file; the family stack takes over again. */
  clearFace: () => void
  /** The stored font's bytes, for building a `FontFace`; null when none is stored. */
  loadFace: () => Promise<LyricFaceFile | null>
  /** A font file was installed or removed. */
  onFace: (listener: () => void) => () => void
  clock: (clock: LyricClock) => void
  onShown: (listener: () => void) => () => void
  onHidden: (listener: () => void) => () => void
  onState: (listener: (state: LyricWindowState) => void) => () => void
  onClock: (listener: (clock: LyricClock) => void) => () => void
  /** Overlay only: the pointer entered or left the card. */
  onHover: (listener: (hot: boolean) => void) => () => void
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
    setDisplay(option: keyof LyricDisplayOptions, enabled: boolean): void {
      ipcRenderer.send(LYRICS_DISPLAY, option, enabled)
    },
    setFace(family: string): void {
      ipcRenderer.send(LYRICS_FACE, family)
    },
    pickFace(): Promise<LyricFacePick> {
      return ipcRenderer.invoke(LYRICS_FACE_PICK).then((value: unknown) => {
        const pick = value as Partial<LyricFacePick> | null
        return {
          name: typeof pick?.name === 'string' ? pick.name : null,
          rejected: pick?.rejected === 'too-large' ? 'too-large' : null,
        }
      })
    },
    clearFace(): void {
      ipcRenderer.send(LYRICS_FACE_CLEAR)
    },
    loadFace(): Promise<LyricFaceFile | null> {
      return ipcRenderer.invoke(LYRICS_FACE_LOAD).then((value: unknown) => {
        const file = value as Partial<LyricFaceFile> | null
        return file?.data instanceof ArrayBuffer ? { data: file.data } : null
      })
    },
    onFace(listener: () => void): () => void {
      return subscribe(LYRICS_FACE_CHANGED, listener)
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
  }
}
