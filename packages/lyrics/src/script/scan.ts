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
 * delivery rate, which `timeline`'s problem — nothing here knows a single
 * timestamp.
 *
 * Latin syllable counting is the classic vowel-group heuristic. It is wrong on
 * the same words every such counter is wrong on — it reads "every" as three
 * beats, where it is sung as two — and that is a deliberate trade: it is right
 * far more often than a character count, and a lyric line is far too short for
 * its errors to compound. The one correction worth making is the silent final
 * `e` ("love" is one beat, not two), because English lyrics are full of it.
 */

import type { LyricScript, LyricWeight } from './model'
import { graphemes } from './glyph'
import {
  DIGIT_GLYPH,
  LATIN_CHAR,
  LATIN_LEAD,
  MARKS,
  MARK_RUN,
  SYLLABIC,
  SYLLABIC_LEAD,
  TOKEN,
} from './pattern'

/**
 * One raw piece of a line, before punctuation is attached to the note it
 * follows.
 *
 * `silent` is the difference between "what is sung" and "what is waited
 * through", the only distinction the two public views disagree about.
 */
export interface Piece {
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
  const other = /\p{L}/u.test(text.replace(SYLLABIC, '').replace(LATIN_CHAR, ''))
  if (other)
    return syllabic > 0 || latin > 0 ? 'mixed' : 'other'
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
  const runs = word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[aeiouy]+/g)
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
export function scan(text: string): Piece[] {
  const pieces: Piece[] = []
  for (const match of text.matchAll(TOKEN)) {
    const value = match[0]
    if (SYLLABIC_LEAD.test(value)) {
      pieces.push({ text: value, weight: 1, silent: false })
      continue
    }
    if (LATIN_LEAD.test(value)) {
      pieces.push({ text: value, weight: latinSyllables(value), silent: false })
      continue
    }
    if (/^\p{L}/u.test(value)) {
      // Estimate beats from graphemes when the writing system has no syllable model.
      pieces.push({ text: value, weight: Math.max(1, graphemes(value).length / 2), silent: false })
      continue
    }
    if (DIGIT_GLYPH.test(value)) {
      // Read one digit at a time, which is how a lyric sheet prints them.
      pieces.push({ text: value, weight: [...value].length, silent: false })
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
