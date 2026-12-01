/**
 * Turning a line's tokens into reveal windows — the two ways a line can be
 * performed.
 *
 * - **Timed** — the platform shipped a window per word, so the reveal *is*
 *   those windows. Nothing is estimated, no punctuation is re-priced, and the
 *   sheet's own silences are kept as silence because each word stops where the
 *   platform said it stops. This is the plan a word-timed sheet exists for.
 * - **Estimated** — line starts only, so each token gets a reveal window sized
 *   to its sung weight and then a gap sized to its punctuation.
 *
 * The estimated path is the whole difference between a karaoke wipe and Apple
 * Music's reading: after a comma the view does not slow the next word down, it
 * stops — the word lands, the line waits a beat, then the next word arrives.
 */

import type { LyricToken } from '../script'
import type { LyricSourceWord, LyricTokenFrame } from './model'

/**
 * Distributes a line's reveal across its tokens, with each pause performed as
 * stillness.
 *
 * The final token's pause is the line's held tail, and the gaps are part of
 * `span` rather than added to it, so a line never reveals past the timestamp of
 * the next one; a tight line simply has its pauses compressed along with
 * everything else.
 */
export function reveal(
  tokens: readonly LyricToken[],
  start: number,
  span: number,
): LyricTokenFrame[] {
  const total = tokens.reduce((sum, token) => sum + token.weight + token.pause, 0)
  if (total <= 0)
    return tokens.map(token => ({ ...token, at: start, until: start }))

  let cursor = 0
  return tokens.map((token) => {
    const at = start + (span * cursor) / total
    cursor += token.weight
    const until = start + (span * cursor) / total
    cursor += token.pause
    return { ...token, at, until }
  })
}

/**
 * Lines the platform's own word windows up with the tokens a renderer draws.
 *
 * The two lists are not the same list. A timed sheet splits by its own rules —
 * `Is ` and `it ` arrive as separate words with the space attached, karaoke-style
 * — while the renderer draws what a reader sees, which is a word per token and a
 * gap between words rather than a trailing space. So each platform word is
 * matched to the token whose text it starts, and a word that a token only
 * *starts* (a sheet splitting a token in two) keeps the last window it touched.
 *
 * The result is one window per token, in token order, each covering the platform
 * words it accounts for. A token the sheet never timed collapses to a zero-length
 * window at the previous word's end, which draws as a word that appears with the
 * one before it — the honest reading of a sheet that skipped it.
 *
 * An empty answer means the two lists could not be lined up at all, and the
 * caller should estimate instead.
 */
export function alignWords(
  tokens: readonly LyricToken[],
  words: readonly LyricSourceWord[],
  start: number,
): LyricTokenFrame[] {
  const frames: LyricTokenFrame[] = []
  let cursor = 0

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!
    // Whitespace is not a beat; the renderer supplies the gaps between words,
    // so the sheet's own spacing is dropped from the comparison.
    const key = tokenKey(token.text)
    let first: LyricSourceWord | null = null
    let last: LyricSourceWord | null = null
    let matched = 0

    // Words are consumed from where the previous token stopped, so a sheet that
    // splits one drawn word across several markers ("Wan" + "derlust") still
    // yields one window for "Wanderlust". A marker has to continue the current
    // token from exactly where the last one ended; anything else belongs to a
    // later token, or to nothing.
    while (cursor < words.length && matched < key.length) {
      const word = words[cursor]!
      const wordKey = tokenKey(word.text)
      if (wordKey.length === 0) {
        cursor += 1
        continue
      }
      if (!key.startsWith(wordKey, matched))
        break
      first ??= word
      last = word
      matched += wordKey.length
      cursor += 1
    }

    // A token the sheet never timed lands with the word before it rather than
    // disappearing: a zero-length window draws the glyph already lit, which is
    // the honest reading of a sheet that skipped it.
    const previous = frames.at(-1)
    const at = first ? first.start : (previous ? previous.until : start)
    const until = last ? last.end : at
    frames.push({ ...token, at, until: Math.max(at, until) })
  }

  // A line whose words do not line up with its tokens at all — a translation
  // slot, a sheet written in a different normalisation — falls back rather than
  // rendering a line of simultaneous words.
  if (frames.length > 0 && frames.every(frame => frame.until <= frame.at))
    return []
  return frames
}

/** Text as it should be compared: whitespace out, case folded. */
function tokenKey(text: string): string {
  return text.replace(/\s+/gu, '').toLowerCase()
}
