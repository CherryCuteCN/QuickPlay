/**
 * Turning a line's tokens into reveal windows — the two ways a line can be
 * performed.
 *
 * - **Timed** — provider windows define the reveal, with time divided among
 *   drawn tokens when their boundaries fall inside a marker.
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
 * Maps provider windows onto the rendered text. A marker can span several
 * tokens, and several markers can cover one token. Split a marker's time
 * across the characters it covers while keeping its original endpoints.
 *
 * If any sung text is unmatched, estimate the whole line so its remaining
 * tokens still have room to reveal.
 */
export function alignWords(
  tokens: readonly LyricToken[],
  words: readonly LyricSourceWord[],
  start: number,
): LyricTokenFrame[] {
  const keys = tokens.map(token => tokenKey(token.text))
  const markers = words
    .map((word) => {
      const key = tokenKey(word.text)
      return { word, key, length: [...key].length }
    })
    .filter(marker => marker.length > 0)
  if (markers.length === 0 || keys.join('') !== markers.map(marker => marker.key).join(''))
    return []

  let cursor = 0
  let offset = 0
  let end = start
  const frames = tokens.map((token, index) => {
    let remaining = [...keys[index]!].length
    if (remaining === 0)
      return { ...token, at: end, until: end }

    const first = markers[cursor]!
    const at = offset === 0 ? first.word.start : end
    while (remaining > 0) {
      const { word, length } = markers[cursor]!
      const consumed = Math.min(remaining, length - offset)
      offset += consumed
      remaining -= consumed

      if (offset === length) {
        end = word.end
        cursor += 1
        offset = 0
      }
      else {
        end = word.start + (word.end - word.start) * (offset / length)
      }
    }
    return { ...token, at, until: Math.max(at, end) }
  })

  return frames.some(frame => frame.until > frame.at) ? frames : []
}

/** Compare sung text independently of spacing, punctuation, and accent encoding. */
function tokenKey(text: string): string {
  return text.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '')
}
