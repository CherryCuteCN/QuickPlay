// Shared by the main process and the sandboxed preload. No Electron or Node imports.

export const MEDIA_SYNC = 'quickplay:media:sync'
export const MEDIA_COMMAND = 'quickplay:media:command'

export type MediaStatus = 'playing' | 'paused' | 'stopped'

export type MediaRepeat = 'off' | 'all' | 'one'

/**
 * The four play modes, restated for the main process.
 *
 * Duplicated from the player package on purpose: this file is imported by the
 * sandboxed preload and the main process, neither of which may pull in a package
 * that expects a DOM.
 */
export type MediaMode = 'order' | 'all' | 'one' | 'shuffle'

export type MediaCommand =
  | 'play'
  | 'pause'
  | 'toggle'
  | 'next'
  | 'previous'
  | 'stop'
  | 'seek'
  /** The OS panel moved its own volume slider; `volume` carries 0..1. */
  | 'volume'
  /** Step the play mode around its cycle, as the capsule's one button does. */
  | 'cycleMode'
  /** The OS panel picked a mode outright; `mode` carries it. */
  | 'setMode'

export interface MediaTrackState {
  id: string
  title: string
  artist: string
  album: string
  /** Absolute url, null when the provider has no cover. */
  artwork: string | null
  /** 0 when unknown. */
  durationMs: number
}

/** One playback snapshot as the renderer publishes it to the OS. */
export interface MediaState {
  status: MediaStatus
  positionMs: number
  /** 0..1. */
  volume: number
  muted: boolean
  /** The one mode playback is in; `shuffle` and `repeat` are its projections. */
  mode: MediaMode
  /** Whether the queue is walking a shuffled order (MPRIS has its own property). */
  shuffle: boolean
  /** The loop rule the mode implies, for panels that only know loop status. */
  repeat: MediaRepeat
  canNext: boolean
  canPrevious: boolean
  track: MediaTrackState | null
}

export interface MediaCommandEvent {
  command: MediaCommand
  positionMs?: number
  /** Present for `volume`: the level the OS panel asked for, 0..1. */
  volume?: number
  /** Present for `setMode`: the mode the OS panel picked outright. */
  mode?: MediaMode
}

export function isMediaStatus(value: unknown): value is MediaStatus {
  return value === 'playing' || value === 'paused' || value === 'stopped'
}

export function isMediaRepeat(value: unknown): value is MediaRepeat {
  return value === 'off' || value === 'all' || value === 'one'
}

export function isMediaMode(value: unknown): value is MediaMode {
  return value === 'order' || value === 'all' || value === 'one' || value === 'shuffle'
}
