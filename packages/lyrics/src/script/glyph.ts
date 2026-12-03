/**
 * Cutting a token into the pieces motion moves through.
 *
 * A word is the right unit for timing but too coarse for motion, so a renderer
 * that can only move whole words has to jump the highlight a whole word at a
 * time. Nothing here knows how long a glyph stays on screen — that is measured
 * in pixels by the layout, which is the only party that can.
 */

import type { LyricGlyph, LyricToken } from './model'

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

export function graphemes(text: string): string[] {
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
  // Keep the shaping context of scripts with joined or reordered glyphs.
  if (token.script === 'symbol' || token.script === 'other')
    return [{ text: token.text }]
  const parts = graphemes(token.text)
  if (parts.length <= 1)
    return [{ text: token.text }]
  return parts.map(part => ({ text: part }))
}
