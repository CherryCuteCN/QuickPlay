/**
 * Reading a lyric line the way a singer reads it: which writing system it is
 * in, how many beats it takes, and where its punctuation asks for silence.
 *
 * Timed lyrics ship one number per line — where the line *starts* — and nothing
 * about the words themselves. Yet "Love" is one beat across four letters, "爱"
 * is one beat in one, "don't" is one beat in five, and a trailing "……" is most
 * of a beat of held silence with no letters at all. A model that counts
 * characters therefore runs Chinese lines roughly twice as fast as English ones
 * and clips every line that ends on a held note.
 *
 * So this module weighs the text before any duration is attached to it:
 * syllables for what is sung, plus a smaller count for the punctuation a singer
 * breathes through. Turning that weight into seconds needs the track's own
 * delivery rate, which is `timeline`'s problem — nothing here knows a single
 * timestamp.
 *
 * Latin syllable counting is the classic vowel-group heuristic. It is wrong on
 * the same words every such counter is wrong on — it reads "every" as three
 * beats, where it is sung as two — and that is a deliberate trade: it is right
 * far more often than a character count, and a lyric line is far too short for
 * its errors to compound. The one correction worth making is the silent final
 * `e` ("love" is one beat, not two), because English lyrics are full of it.
 */

/** The writing systems the timing model treats differently. */
export const lyricScripts = ['cjk', 'latin', 'mixed', 'symbol'] as const

export type LyricScript = (typeof lyricScripts)[number]

/**
 * One glyph, one syllable.
 *
 * Han, kana, and hangul are all written one syllable per character, which is
 * what makes a Chinese, Japanese, or Korean lyric sheet a syllable count for
 * free — and why counting characters as a rough proxy works at all.
 */
const SYLLABIC = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu

const SYLLABIC_GLYPH = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]$/u

const LATIN_CHAR = /\p{Script=Latin}/gu

const LATIN_LEAD = /^\p{Script=Latin}/u

const DIGIT_GLYPH = /^\p{Nd}/u

/**
 * A run of marks, tested as a whole so "……" is one breath instead of two.
 *
 * Every character this module calls punctuation lives in this class and nowhere
 * else. That is what keeps the tokenizer's idea of a mark and the scorer's idea
 * of a mark in agreement — if they drifted, the token weights would stop summing
 * to the line's weight and the reveal would finish early or late.
 */
const MARK_RUN = /^[….~～!！?？。.,，、;；—-]+$/u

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
const MARKS: ReadonlyArray<readonly [RegExp, number]> = [
  [/[….]/, 0.9],
  [/[—-]/, 0.8],
  [/[~～]/, 0.6],
  [/[!！?？]/, 0.5],
  [/[.。]/, 0.5],
  [/[,，、;；]/, 0.25],
]

/** One word, one glyph, one number, or one mark — in reading order. */
const TOKEN = /[\p{Script=Latin}]+(?:['’][\p{Script=Latin}]+)*|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|\p{Nd}+|[….~～!！?？。.,，、;；—-]+|\S/gu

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
 * One raw piece of a line, before punctuation is attached to the note it
 * follows.
 *
 * `silent` is the difference between "what is sung" and "what is waited
 * through", the only distinction the two public views disagree about.
 */
interface Piece {
  text: string
  weight: number
  silent: boolean
}

/**
 * Which writing system dominates a line.
 *
 * `mixed` is its own answer rather than a rounding decision, because a Chinese
 * line with an English hook ("我爱你 baby") is sung at neither rate: a UI may
 * want a different font, and the timing model has to count both halves, which
 * {@link weighLyric} does whatever the label says.
 *
 * A line with no letters at all — "♪♪", "(间奏)", "……" — is `symbol`: something
 * printed on the sheet, but nothing to sing.
 */
export function scriptOf(text: string): LyricScript {
  const syllabic = text.match(SYLLABIC)?.length ?? 0
  const latin = text.match(LATIN_CHAR)?.length ?? 0
  if (syllabic === 0 && latin === 0)
    return 'symbol'
  if (latin === 0)
    return 'cjk'
  if (syllabic === 0)
    return 'latin'
  return 'mixed'
}

/**
 * Syllables in one Latin word, by counting vowel runs.
 *
 * `y` counts as a vowel because it is one in "sky" and "rhythm"; a silent final
 * `e` closes the preceding run instead of opening its own, which is the one
 * correction that pays for itself ("love" is one beat, not two).
 */
function latinSyllables(word: string): number {
  const runs = word.toLowerCase().match(/[aeiouy]+/g)
  if (!runs)
    return 1
  if (runs.length > 1 && /[^aeiouy]e$/i.test(word))
    return runs.length - 1
  return runs.length
}

/** Silence one mark run asks for, scored by its strongest pattern only. */
function markBeats(text: string): number {
  for (const [pattern, beat] of MARKS) {
    if (pattern.test(text))
      return beat
  }
  return 0
}

/**
 * Cuts a line into raw pieces: syllables with their weight, marks with theirs.
 *
 * The single source both public views are built from — {@link weighLyric}
 * sums it, {@link tokenizeLyric} regroups it — so a token list can never
 * disagree with the weight a duration was computed from.
 */
function scan(text: string): Piece[] {
  const pieces: Piece[] = []
  for (const match of text.matchAll(TOKEN)) {
    const value = match[0]
    if (SYLLABIC_GLYPH.test(value)) {
      pieces.push({ text: value, weight: 1, silent: false })
      continue
    }
    if (LATIN_LEAD.test(value)) {
      pieces.push({ text: value, weight: latinSyllables(value), silent: false })
      continue
    }
    if (DIGIT_GLYPH.test(value)) {
      // Read one digit at a time, which is how a lyric sheet prints them.
      pieces.push({ text: value, weight: value.length, silent: false })
      continue
    }
    const beats = MARK_RUN.test(value) ? markBeats(value) : 0
    pieces.push({ text: value, weight: beats, silent: beats > 0 })
  }
  return pieces
}

/**
 * Weighs a line: how many beats it takes, and in which script.
 *
 * The two components are reported separately because they mean different things
 * to a UI: `syllables` is the line's length, `beats` is how much of it is air.
 */
export function weighLyric(text: string): LyricWeight {
  let syllables = 0
  let beats = 0
  for (const piece of scan(text)) {
    if (piece.silent)
      beats += piece.weight
    else
      syllables += piece.weight
  }
  return { script: scriptOf(text), syllables, beats, weight: syllables + beats }
}

/**
 * Splits a line into the pieces an animation reveals one at a time.
 *
 * The unit follows the language, because it follows what is heard: a Chinese
 * line lands glyph by glyph, an English one word by word, and a number digit by
 * digit ("2 0 2 4"). Whitespace is dropped — it is layout, not a beat — and a
 * mark is folded into the note before it, so "再见，" spends its comma's breath
 * on "见" rather than on a mark nobody sings.
 *
 * A mark with no note before it keeps its own token: the opening "……" of a line
 * is a held silence, and folding it into nothing would make the tokens sum to
 * less than the line's weight — the reveal would finish early.
 */
export function tokenizeLyric(text: string): LyricToken[] {
  const tokens: LyricToken[] = []
  for (const piece of scan(text)) {
    const previous = tokens.at(-1)
    if (piece.silent && previous) {
      previous.text += piece.text
      previous.pause += piece.weight
      continue
    }
    tokens.push({
      text: piece.text,
      weight: piece.weight,
      pause: piece.silent ? piece.weight : 0,
      script: piece.silent ? 'symbol' : scriptOf(piece.text),
    })
  }
  return tokens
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

/**
 * Grapheme segmentation, so a letter and its accent stay one piece.
 *
 * `Intl.Segmenter` is in every runtime this runs in; the spread is the fallback
 * for a build that dropped it, and it degrades to code points — wrong for a
 * combining accent, right for everything else.
 */
const SEGMENTER = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null

function graphemes(text: string): string[] {
  if (!SEGMENTER)
    return [...text]
  return [...SEGMENTER.segment(text)].map(part => part.segment)
}

/**
 * Cuts one token into the pieces motion moves through.
 *
 * A mark run stays whole: punctuation carries no beat of its own, and a comma
 * pulsing on its own is noise. A single-grapheme token — every Han character,
 * every lone digit — is returned as itself, which makes the caller's loop
 * uniform: one glyph or nine, it just walks the list.
 *
 * Note what is deliberately *not* here: no weight, no duration, no share. Those
 * belong to the layout, because the honest measure of "how long is this piece on
 * screen" is its width in pixels, and only the renderer knows that. A letter and
 * a Han character are both one glyph; they are not the same amount of reading.
 */
export function glyphsOf(token: LyricToken): LyricGlyph[] {
  if (token.text.length === 0)
    return []
  if (token.script === 'symbol')
    return [{ text: token.text }]
  const parts = graphemes(token.text)
  if (parts.length <= 1)
    return [{ text: token.text }]
  return parts.map(part => ({ text: part }))
}
