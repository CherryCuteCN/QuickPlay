// Shared by the main process and the sandboxed preload. No Electron or Node imports.

export const MEDIA_SYNC = 'quickplay:media:sync'
export const MEDIA_COMMAND = 'quickplay:media:command'

export type MediaStatus = 'playing' | 'paused' | 'stopped'

export type MediaRepeat = 'off' | 'all' | 'one'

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
  shuffle: boolean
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
}

export function isMediaStatus(value: unknown): value is MediaStatus {
  return value === 'playing' || value === 'paused' || value === 'stopped'
}

export function isMediaRepeat(value: unknown): value is MediaRepeat {
  return value === 'off' || value === 'all' || value === 'one'
}
