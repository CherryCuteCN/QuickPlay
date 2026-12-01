/**
 * Public surface of the lyrics package.
 *
 * Two layers, both provider-neutral:
 *
 * - `script` reads a line: its writing system, its syllable/breath weight, and
 *   the tokens an animation reveals one at a time.
 * - `timeline` turns a provider's line-level timestamps into a full animation
 *   plan — when each token lights up and how long the finished line is held
 *   before the view moves on, which is the pause Apple Music's lyric view is
 *   built around.
 *
 * The entry point callers want is {@link timelineFromLyrics}: it accepts the
 * `LyricLine[]` every provider already returns, so a renderer needs no
 * knowledge of the platform that produced the sheet.
 */

export type { LyricGlyph, LyricScript, LyricToken, LyricWeight } from './script'
export { glyphsOf, lyricScripts, scan, scriptOf, tokenizeLyric, weighLyric } from './script'

export type {
  LyricFrame,
  LyricFrameKind,
  LyricPhase,
  LyricPlayhead,
  LyricSourceLine,
  LyricSourceWord,
  LyricTimeline,
  LyricTimingOptions,
  LyricTokenFrame,
} from './timeline'
export { TIMING_DEFAULTS, timelineFromLyrics } from './timeline'
