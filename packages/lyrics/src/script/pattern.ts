/**
 * The character classes every part of the reading layer agrees on.
 *
 * Nothing else in the package writes a script or punctuation range of its own.
 * That is what keeps the tokenizer's idea of a mark and the scorer's idea of a
 * mark in agreement — if they drifted, the token weights would stop summing to
 * the line's weight and the reveal would finish early or late.
 */

/**
 * One glyph, one syllable.
 *
 * Han, kana, and hangul are all written one syllable per character, which is
 * what makes a Chinese, Japanese, or Korean lyric sheet a syllable count for
 * free — and why counting characters as a rough proxy works at all.
 */
const SYLLABIC_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

export const SYLLABIC = new RegExp(SYLLABIC_CHAR.source, 'gu')

export const SYLLABIC_LEAD = new RegExp(`^${SYLLABIC_CHAR.source}`, 'u')

export const LATIN_CHAR = /\p{Script=Latin}/gu

export const LATIN_LEAD = /^\p{Script=Latin}/u

export const DIGIT_GLYPH = /^\p{Nd}/u

/**
 * A run of marks, tested as a whole so "……" is one breath instead of two.
 *
 * Every character this package calls punctuation lives in this class and
 * nowhere else.
 */
export const MARK_RUN = /^[….~～!！?？。.,，、;；—-]+$/u

/**
 * How much silence each kind of mark asks for, in beats of the same unit as a
 * syllable.
 *
 * A comma is a breath inside the line; a full stop closes it; an ellipsis or a
 * dash is the sung-out tail of a held note. A mark is scored by the strongest
 * pattern it contains, so "……？" costs an ellipsis rather than an ellipsis plus
 * a question mark. Anything unlisted — quotes, brackets, the odd asterisk —
 * costs nothing, because it is punctuation of the page, not of the performance.
 *
 * Deliberately not global regexes: these are used with `test`, and a global
 * flag would leave `lastIndex` behind and make the second call lie.
 */
export const MARKS: ReadonlyArray<readonly [RegExp, number]> = [
  [/[….]/, 0.9],
  [/[—-]/, 0.8],
  [/[~～]/, 0.6],
  [/[!！?？]/, 0.5],
  [/[.。]/, 0.5],
  [/[,，、;；]/, 0.25],
]

const LATIN_RUN = String.raw`(?:${LATIN_CHAR.source}\p{M}*)+`

/** One word, one glyph, one number, or one mark — in reading order. */
export const TOKEN = new RegExp([
  `${LATIN_RUN}(?:['’]${LATIN_RUN})*`,
  String.raw`${SYLLABIC_CHAR.source}\p{M}*`,
  String.raw`(?:(?!${SYLLABIC_CHAR.source}|${LATIN_CHAR.source})\p{L}[\p{M}\u200c\u200d]*)+`,
  /\p{Nd}+/u.source,
  /[….~～!！?？。.,，、;；—-]+/.source,
  /\S/.source,
].join('|'), 'gu')
