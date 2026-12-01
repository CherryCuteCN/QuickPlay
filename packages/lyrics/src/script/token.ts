/**
 * Grouping a line's pieces into the units an animation reveals one at a time.
 *
 * The unit follows the language, because it follows what is heard: a Chinese
 * line lands glyph by glyph, an English one word by word, and a number digit by
 * digit ("2 0 2 4").
 */

import type { LyricToken } from './model'
import { scan, scriptOf } from './scan'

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
