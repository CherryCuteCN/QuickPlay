/**
 * The lyric sheet, in the shape every provider answers with.
 *
 * Part of the neutral `music` layer rather than a sibling of it: a lyric sheet
 * is one of the things a `MusicSource` answers about a track, next to its
 * quality menu and its hook point. Only the *format* it arrives in differs per
 * platform, and that difference stops at the readers in `formats/`.
 *
 * A lyric view has to draw the same thing whatever platform the words came from:
 * lines, their start and end times, optional translations and pronunciation
 * guides, and — on the platforms that ship it — a window per word. Everything
 * below that differs between platforms (QRC, LRC, KRC, YRC, an API that returns
 * JSON) is a *reader*'s problem, not the view's.
 *
 * Nothing here imports the catalog models. A sheet crosses the process boundary
 * on its own, so it must not drag the whole provider surface with it, and the
 * provider is kept as a plain string for exactly that reason.
 */

/** One timed word, in seconds from the top of the track. */
export interface LyricWord {
  text: string
  /** Start, in seconds. */
  start: number
  /** End, in seconds. Equal to `start` when the platform gave no duration. */
  end: number
}

/** One lyric line, timed by the platform that served it. */
export interface LyricLine {
  /** Line start, in seconds from the top of the track. */
  time: number
  text: string
  /** A translation sharing this line's timestamp, when the platform ships one. */
  translation: string | null
  /** A provider-supplied pronunciation guide sharing this line's timestamp. */
  romanization?: string | null
  /**
   * Line end in seconds, when the platform declared one.
   *
   * Null means the platform timed line starts only — LRC says nothing about
   * where a line stops. The view must be able to tell that from "the platform
   * said zero", because the two plan differently: one estimates a length, the
   * other draws a zero-length line.
   */
  end?: number | null
  /**
   * Word-level timings, in order, when the platform shipped them.
   *
   * This is the difference between replaying a performance and estimating one.
   * A view that receives words lights each at its own timestamp; a view that
   * receives none plans the line from its text and the track's tempo.
   */
  words?: LyricWord[]
}

/**
 * One line as a *format reader* found it, before translation and cleanup.
 *
 * `start`/`end` are named rather than `time`/`end` because every format calls the
 * start something of its own (`[1000,2000]` in QRC, `[00:01.23]` in LRC), and a
 * reader should not have to pretend it already knows the shared vocabulary.
 */
export interface SheetLine {
  /** Line start, in seconds. */
  start: number
  /** Line end, in seconds, when the format declared one. */
  end: number | null
  text: string
  words: LyricWord[]
}

/** The lyric sheet for one song. Empty `lines` means the track has no words. */
export interface LyricSheet {
  /** Provider id the sheet came from, e.g. `qqmusic`. */
  provider: string
  /** Provider song id. */
  songId: string
  /**
   * Name of the format the winning body was in, e.g. `qrc` or `lrc`.
   *
   * Kept for diagnostics — it is the one fact that explains why a track gets a
   * word-by-word reveal and its neighbour only gets a line sweep.
   */
  format: string
  /**
   * Whether {@link lines} carry word timings.
   *
   * Sent alongside rather than derived by the view so an overlay can tell "this
   * sheet has no words" from "this line has no words" without scanning every
   * line on each clock tick.
   */
  wordTimed: boolean
  lines: LyricLine[]
}

/** A sheet with no words at all, for a track that has none or a lookup that failed. */
export function emptyLyricSheet(provider: string, songId: string): LyricSheet {
  return { provider, songId, format: 'none', wordTimed: false, lines: [] }
}

/** True when any line carries a word window. */
export function hasWordTimings(lines: readonly LyricLine[]): boolean {
  return lines.some(line => (line.words?.length ?? 0) > 0)
}
