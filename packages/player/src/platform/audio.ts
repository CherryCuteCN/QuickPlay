/**
 * Minimal audio surface the engine drives.
 *
 * `HTMLAudioElement` satisfies it, so the browser renderer passes one straight
 * in. Tests pass a plain object, which keeps the engine free of DOM globals.
 *
 * The optional members are the ones a stub is allowed to leave out: a test that
 * does not care about buffering should not have to model `TimeRanges`. The
 * engine treats their absence as "nothing known", never as an error.
 */

/** The `TimeRanges` shape, restated so this package needs no DOM lib. */
export interface TimeRangesLike {
  readonly length: number
  start(index: number): number
  end(index: number): number
}

export interface AudioElementLike {
  src: string
  volume: number
  muted: boolean
  currentTime: number
  readonly duration: number
  /** Optional so a stub does not have to model preloading. */
  preload?: string
  /** Stretches already downloaded. Absent on a stub that ignores buffering. */
  readonly buffered?: TimeRangesLike
  /**
   * `HTMLMediaElement`'s ready-state ladder (0 = nothing, 4 = enough to finish).
   *
   * Only read to avoid treating a `waiting` that fires while the element still
   * has data as a stall; a stub may omit it, which the engine reads as unknown.
   */
  readonly readyState?: number
  /** Playback rate, 1 by default. Optional for the same reason as `preload`. */
  playbackRate?: number
  play(): Promise<void>
  pause(): void
  load(): void
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

/** `HTMLMediaElement.HAVE_FUTURE_DATA` — enough buffered to keep playing. */
export const HAVE_FUTURE_DATA = 3
