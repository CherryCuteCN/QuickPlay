/**
 * Playback state shared by every player surface.
 *
 * The player is framework-agnostic: it owns a snapshot object and notifies
 * subscribers. UI layers (Vue, Electron renderer) read the snapshot instead of
 * holding their own audio state.
 */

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
}

export type PlayerListener = (snapshot: PlayerSnapshot) => void
