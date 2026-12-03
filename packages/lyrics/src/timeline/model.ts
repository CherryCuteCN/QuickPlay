/**
 * The shapes the timing layer hands out.
 *
 * Two families live here and they are worth keeping apart: the *source* types
 * (`LyricSourceLine`, `LyricSourceWord`) are what a provider gives us, and the
 * *plan* types (`LyricFrame`, `LyricTimeline`, `LyricPlayhead`) are what a
 * renderer consumes. Nothing in the planner may hand a source type back out.
 */

import type { LyricScript, LyricToken } from '../script'

/**
 * One word the platform timed itself.
 *
 * Deliberately structural: any provider that ships word timings can satisfy
 * this without the lyrics package knowing which platform it came from.
 */
export interface LyricSourceWord {
  text: string
  /** Start, in seconds from the top of the track. */
  start: number
  /** End, in seconds. Equal to `start` when the platform gave no duration. */
  end: number
}

/**
 * One timed line, as it crosses into the timing model.
 *
 * Structural on purpose — it names only the fields the planner reads — but the
 * neutral sheet every provider answers with (`LyricLine` in
 * `@quickplay/providers`) satisfies it exactly, so no adapter stands between the
 * reader and the view.
 *
 * `words` is the difference between two plans. When a provider ships the
 * performance — QQ's word-timed sheet does — the reveal replays it, and nothing
 * below has to estimate how the line is sung. When it does not, the line's
 * rhythm is planned from its text and the song's own tempo, which is what
 * {@link LyricTimingOptions.rate} exists to tune.
 */
export interface LyricSourceLine {
  /** Line start, in seconds from the top of the track. */
  time: number
  text: string
  /** A translation sharing this line's timestamp, when the provider ships one. */
  translation?: string | null
  romanization?: string | null
  /**
   * Line end, in seconds, when the platform declared one.
   *
   * Only meaningful for a line with no words: a worded line's end is its last
   * word's, and the sheet's own line duration is then the held note after it.
   */
  end?: number | null
  /**
   * Word-level timings, in order, when the platform shipped them.
   *
   * Absent or empty means "line starts only" — the common case for LRC.
   */
  words?: readonly LyricSourceWord[]
}

/** One token's reveal window, in seconds from the top of the track. */
export interface LyricTokenFrame extends LyricToken {
  /** When this token begins to light up. */
  at: number
  /**
   * When this token is fully revealed.
   *
   * Every token stays on screen afterwards; this is a reveal end, not a hide.
   */
  until: number
}

/** How a frame behaves, so a renderer can pick a look without re-reading text. */
export type LyricFrameKind =
  /** Sung words: `tokens` is what the reveal drives. */
  | 'line'
  /** No singable text ("♪", "……", an empty translation slot): nothing to reveal. */
  | 'interlude'

/**
 * What the view is doing at one instant.
 *
 * Apple Music's lyric view is three distinct looks, not one with a pause in it,
 * and the difference is what makes it feel scored rather than timed:
 *
 * - `revealing` — words are arriving; the fill sweeps across the line.
 * - `holding` — the line is complete and stays put for a beat. This is the
 *   brief silence after a phrase, and the line is still the subject.
 * - `dots` — the gap ran long, the finished line has left, and the view shows a
 *   pulsing indicator instead. Instrumental breaks and outros land here; a
 *   renderer that only knows "not singing" would leave a dead line on screen
 *   for the whole solo.
 */
export type LyricPhase = 'revealing' | 'holding' | 'dots'

/** One line's whole animation plan. */
export interface LyricFrame {
  /** Position in the plan, so a renderer can compare against its own state. */
  index: number
  /** Line start, in seconds. Always the provider's own timestamp, never a guess. */
  start: number
  /**
   * When the last token finished revealing.
   *
   * Equals `start` for an interlude. The line stays on screen past this point;
   * that is what {@link hold} describes.
   */
  end: number
  /**
   * When the next line takes over — the next frame's start, or the end of the
   * track when the caller supplied its length.
   */
  until: number
  /**
   * Seconds between the words finishing and the next line starting.
   *
   * This is the animated pause: the amount of time a finished line sits still
   * before the view moves on. Zero means the song runs straight into the next
   * line; a large value is a held note or an instrumental break.
   */
  hold: number
  /**
   * Whether {@link hold} is long enough to read as an instrumental break rather
   * than a breath between lines.
   *
   * A renderer typically keeps the last line visible and pulses a "•••"
   * indicator during a rest, instead of waiting on a line that is already done.
   */
  rest: boolean
  /**
   * Seconds into the pause before the view stops showing this line.
   *
   * Apple Music does not hold a finished line for the whole gap: it keeps the
   * line for a beat, then dissolves to the pulsing indicator. Splitting the
   * pause at this point is what makes a long break read as an interlude rather
   * than as a stalled lyric. Equals `until` when the pause is short enough to
   * hold throughout, so a renderer cannot get the boundary wrong.
   */
  dotsAt: number
  kind: LyricFrameKind
  text: string
  translation: string | null
  romanization: string | null
  script: LyricScript
  /** Reveal windows, in order. Empty for an interlude. */
  tokens: LyricTokenFrame[]
}

/** The animation plan for one track. */
export interface LyricTimeline {
  /**
   * The song's delivery rate in beats (syllables) per second.
   *
   * Exposed because it is the one number that explains the plan — a diagnostic
   * shows it, and a caller tuning {@link LyricTimingOptions.rate} compares to it.
   */
  rate: number
  /** Frames in start order. */
  frames: LyricFrame[]
  /** Seconds of instrumental intro before the first line; 0 when it opens singing. */
  lead: number
  /**
   * Index of the frame on screen at `time`, or -1 before the first line.
   *
   * In a gap the answer is the line that just finished, not the one coming up,
   * because that is what a lyric view is still showing — the completed line sits
   * there during its {@link LyricFrame.hold}.
   */
  frameAt(time: number): number
  /**
   * Everything a renderer needs for one instant: the line on screen, which
   * token has landed last, and whether the view is mid-reveal or in its pause.
   *
   * This is the call a `requestAnimationFrame` loop makes. Splitting it out of
   * {@link frameAt} keeps that loop free of comparisons against three different
   * timestamps, and makes "is this an animated pause or still singing?" a single
   * boolean the renderer cannot get wrong.
   */
  stateAt(time: number): LyricPlayhead
}

/** What the lyric view is doing at one instant. */
export interface LyricPlayhead {
  /** The line on screen, or null before the first one starts. */
  frame: LyricFrame | null
  /** Index of the last token that has landed, or -1 when none has yet. */
  token: number
  /** True while tokens are still arriving — the line is being sung. */
  revealing: boolean
  /**
   * True after the words finished but before the next line begins.
   *
   * The animated pause: the finished line is on screen, nothing is arriving,
   * and there is still time to spend. A renderer shows a breathing indicator
   * here rather than a static line.
   */
  holding: boolean
  /**
   * The three-way answer, which is what a renderer should branch on.
   *
   * `revealing` and `holding` are kept as the two booleans they always were —
   * most views only care about those — but `dots` is the third state, and it is
   * not a kind of holding: the line is gone and an indicator is on screen.
   */
  phase: LyricPhase
  /**
   * How far into the current token's reveal we are, 0..1.
   *
   * This is what makes the fill continuous rather than stepped. Apple Music
   * sweeps a gradient across a word as it is sung; a renderer that only knows
   * "token landed / not yet" can only colour whole glyphs, which reads as a
   * karaoke machine. Multiply by the token's weight to know how much of the
   * word is filled. `0` when no token is in flight.
   */
  progress: number
  /**
   * How much of the whole line is filled, 0..1, weighted by syllables.
   *
   * The single-line fallback for a renderer that fills a line as one run of
   * text instead of per token. Reaches exactly 1 at {@link LyricFrame.end}.
   */
  fill: number
}

export interface LyricTimingOptions {
  /**
   * Track length in seconds, when known.
   *
   * Only used to give the final line an `until` instead of leaving it open, so
   * a lyric view holds the last line to the end of the song rather than
   * scrolling it away the instant it is sung.
   */
  duration?: number | null
  /**
   * Force the delivery rate, in beats per second.
   *
   * Leave it out to measure the song; pass it to preview a lyric sheet whose
   * timestamps are known to be unreliable, or to hold several songs to one
   * tempo.
   */
  rate?: number
  /** Shortest a line's reveal may be, in seconds. Default 0.45. */
  minLine?: number
  /**
   * How far a line's tempo may drift from the song's own, in neighbours.
   *
   * Zero measures the whole song at one rate; larger values let a chorus
   * outrun its verses. Default 3 either side, blended 60/40 toward local.
   */
  localWindow?: number
  /**
   * Hold length that counts as an instrumental break, in seconds. Default 4.
   *
   * Four seconds is longer than any breath between two sung lines and shorter
   * than a solo section.
   */
  restAt?: number
  /**
   * How long a finished line stays on screen before the view dissolves to the
   * pulsing indicator, in seconds. Default 1.6.
   *
   * Apple Music keeps the line just long enough to be read and then clears it —
   * holding a completed line through a whole solo is what makes a lyric view
   * feel stuck. Only applies once the pause outlasts it; a shorter pause shows
   * the line throughout.
   */
  lingering?: number
}
