// Shared by the lyrics overlay, the player capsule, and the Electron main
// process. No DOM, Node, or Electron imports: both typechecks have to accept it.

/** Smallest lyric type, in CSS pixels. Below this the line stops being a lyric. */
export const LYRIC_FONT_MIN = 18
/** Largest lyric type. Past this the floating window stops reading as a caption. */
export const LYRIC_FONT_MAX = 64
/** The size a fresh overlay opens at. */
export const LYRIC_FONT_DEFAULT = 34
/** How far one press of the size buttons moves the type. */
export const LYRIC_FONT_STEP = 2

const ID_PATTERN = /^[0-9A-Za-z]+$/
const TEXT_LIMIT = 256
const PROVIDER_LIMIT = 32
/** A day. Longer than any track, short enough to reject a garbage clock. */
const TIME_LIMIT = 60 * 60 * 24

/**
 * Where playback is, as the capsule reports it.
 *
 * The overlay is its own renderer, so it cannot read the audio element. This is
 * the sample it interpolates from: `position` was true at `at`, and while
 * `playing` is set the overlay advances the clock itself instead of waiting for
 * the next tick.
 */
export interface LyricClock {
  /** Provider id the song belongs to, e.g. `qqmusic`. */
  provider: string
  /** Provider song id. */
  id: string
  /** Track title, painted while the sheet is still loading. */
  name: string
  /** Playhead in seconds at {@link at}. */
  position: number
  /** Track length in seconds, 0 when the player does not know it yet. */
  duration: number
  playing: boolean
  /** `Date.now()` when `position` was sampled. */
  at: number
}

/** What both windows need to paint the lyrics button and the overlay chrome. */
export interface LyricWindowState {
  /** The overlay is on screen (or on its way there). */
  open: boolean
  /**
   * Clicks pass through the overlay.
   *
   * The lock lives on the window, so the capsule is the control that can still
   * reach it: a locked overlay cannot press its own unlock.
   */
  locked: boolean
  /** Current lyric type, in CSS pixels, already clamped. */
  fontSize: number
}

export function clampLyricFont(value: number): number {
  if (!Number.isFinite(value))
    return LYRIC_FONT_DEFAULT
  const stepped = Math.round(value / LYRIC_FONT_STEP) * LYRIC_FONT_STEP
  return Math.min(LYRIC_FONT_MAX, Math.max(LYRIC_FONT_MIN, stepped))
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, TEXT_LIMIT) : ''
}

/** Structural check for a clock arriving over IPC from the capsule. */
export function isLyricClock(value: unknown): value is LyricClock {
  if (!value || typeof value !== 'object')
    return false
  const body = value as Record<string, unknown>
  if (typeof body.provider !== 'string' || body.provider.length === 0 || body.provider.length > PROVIDER_LIMIT)
    return false
  if (typeof body.id !== 'string' || !ID_PATTERN.test(body.id))
    return false
  if (text(body.name).trim().length === 0)
    return false
  if (typeof body.position !== 'number' || !Number.isFinite(body.position) || body.position < 0 || body.position > TIME_LIMIT)
    return false
  if (typeof body.duration !== 'number' || !Number.isFinite(body.duration) || body.duration < 0 || body.duration > TIME_LIMIT)
    return false
  if (typeof body.playing !== 'boolean')
    return false
  if (typeof body.at !== 'number' || !Number.isFinite(body.at))
    return false
  return true
}

/** Structural check for the overlay state the main process broadcasts. */
export function isLyricWindowState(value: unknown): value is LyricWindowState {
  if (!value || typeof value !== 'object')
    return false
  const body = value as Record<string, unknown>
  return typeof body.open === 'boolean'
    && typeof body.locked === 'boolean'
    && typeof body.fontSize === 'number'
    && Number.isFinite(body.fontSize)
}
