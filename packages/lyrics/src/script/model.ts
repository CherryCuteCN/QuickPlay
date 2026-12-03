/**
 * The shapes the reading layer hands out.
 *
 * Kept in their own module so the scorer, the tokenizer, and the glyph splitter
 * can all agree on them without importing each other, and so the public surface
 * has one file to name every type from.
 */

/** The writing systems the timing model treats differently. */
export const lyricScripts = ['cjk', 'latin', 'other', 'mixed', 'symbol'] as const

export type LyricScript = (typeof lyricScripts)[number]

/** One displayable piece of a line, with the weight it costs to sing. */
export interface LyricToken {
  /** The token as it will be drawn: a word, a glyph, a number, or marks. */
  text: string
  /** Sung beats this token occupies, in the same unit as {@link LyricWeight.weight}. */
  weight: number
  /**
   * Beats of silence this token leaves behind it, from the punctuation it
   * carries.
   *
   * Kept apart from `weight` because they are performed differently: the word
   * is *revealed* over `weight`, then nothing moves for `pause`. A renderer that
   * only knows a total cannot draw that distinction — it would either stretch
   * the word to cover the comma's breath or swallow the breath entirely.
   */
  pause: number
  /**
   * Which script the token is written in.
   *
   * Marks are `symbol`: punctuation belongs to no language, and a UI that
   * staggers tokens by script should treat a mark like the space between words.
   */
  script: LyricScript
}

/** What one line costs to sing, and in which script. */
export interface LyricWeight {
  script: LyricScript
  /** Beats carried by sung syllables. */
  syllables: number
  /** Extra beats asked for by punctuation. */
  beats: number
  /** The two added up — the number a duration is computed from. */
  weight: number
}

/**
 * One drawable piece of a token: a letter, a character, a digit, or a mark run.
 *
 * This is the *sub-token* unit, and it exists because a word is the right unit
 * for timing but too coarse for motion. "Wanderlust" is one beat-group, but it
 * is nine places the eye can be; a view that can only move a whole word at a
 * time has to jump the highlight nine letters at once.
 *
 * Non-alphabetic writing needs no splitting and gets none: a Chinese line is
 * already one token per character, so `glyphsOf` returns it whole. The unit
 * therefore adapts to the language by itself — and the *timing* of the hand-off
 * is measured in pixels rather than by count, which is the part that matters:
 * a Han character is two to three times the width of a Latin letter, so it holds
 * the highlight proportionally longer, exactly as it takes longer to read.
 */
export interface LyricGlyph {
  text: string
}
