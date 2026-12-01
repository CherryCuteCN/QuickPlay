/**
 * Public surface of the reading layer.
 *
 * Three questions a renderer asks about a line, each answered by one module:
 *
 * - `scan` — what does it cost to sing? ({@link weighLyric}, {@link scriptOf})
 * - `token` — where does the animation reveal it? ({@link tokenizeLyric})
 * - `glyph` — where inside a token can motion move? ({@link glyphsOf})
 *
 * They share one set of character classes (`pattern`) and one vocabulary of
 * shapes (`model`), so a token list can never disagree with the weight a
 * duration was computed from.
 */

export type { LyricGlyph, LyricScript, LyricToken, LyricWeight } from './model'
export { lyricScripts } from './model'

export { scan, scriptOf, weighLyric } from './scan'
export { tokenizeLyric } from './token'
export { glyphsOf } from './glyph'
