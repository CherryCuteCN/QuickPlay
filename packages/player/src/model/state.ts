/**
 * Playback state shared by every player surface.
 *
 * The player is framework-agnostic: it owns a snapshot object and notifies
 * subscribers. UI layers (Vue, Electron renderer) read the snapshot instead of
 * holding their own audio state.
 */

import type { QualityOutcome } from './quality'
import type { RepeatMode } from './repeat'

/** One playable item. UI maps provider catalog models onto this shape. */
export interface PlayerTrack {
  /** Stable id, unique inside a single queue. */
  id: string
  /** Provider id the track came from, e.g. `qqmusic`. */
  provider: string
  name: string
  /** Joined artist names, empty when unknown. */
  artist: string
  /** Album name, empty when unknown. */
  album: string
  /** Duration in seconds, null when the provider did not report one. */
  duration: number | null
  /** Direct media url resolved by the provider. */
  url: string
  /**
   * Cover image the OS media panel can show, null when the provider has none.
   * Only absolute `https:` urls survive, because system surfaces fetch them
   * outside the renderer's CSP.
   */
  artwork: string | null
}

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error'

export interface PlayerSnapshot {
  status: PlayerStatus
  /** Current track, null while the queue is empty. */
  track: PlayerTrack | null
  /** Position in seconds. */
  position: number
  /** Duration in seconds, 0 while unknown. */
  duration: number
  /** 0..1. */
  volume: number
  muted: boolean
  /** Id of the active track, null while the queue is empty. */
  activeId: string | null
  /** Set when `status` is `error`. */
  error: string | null
  /**
   * Quality of the current stream, null before the first resolution.
   *
   * `requested` and `delivered` differ whenever a provider could not honour the
   * selection, which is the normal case for a free account asking for lossless.
   */
  quality: QualityOutcome | null
  /**
   * How playback continues when the current track ends.
   *
   * Mirrored into the snapshot so a surface can paint the mode it is in without
   * reading a second source: the control, the queue and the OS panel all have
   * to agree, and the snapshot is the one thing every subscriber already sees.
   */
  repeat: RepeatMode
}

export type PlayerListener = (snapshot: PlayerSnapshot) => void
