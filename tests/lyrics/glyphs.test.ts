/**
 * Cutting a token into the pieces motion moves through.
 *
 * The unit has to follow the language without being told which language it is
 * looking at. A Latin word is one timing unit but many places the eye can be, so
 * it is split into letters; a Han character is already one character, so
 * splitting it further would produce no change at all. Both fall out of the same
 * call, and both are then advanced by *pixel width* in the renderer — which is
 * the part that keeps a wide character on screen longer than a narrow letter.
 */

import { describe, expect, it } from 'vitest'
import { glyphsOf, scriptOf, tokenizeLyric } from '../../packages/lyrics/src/script'

/** Glyph texts for a line's tokens, in order. */
function glyphTexts(text: string): string[][] {
  return tokenizeLyric(text).map(token => glyphsOf(token).map(glyph => glyph.text))
}

describe('glyphsOf', () => {
  it('splits a Latin word into letters', () => {
    // The word stays one token for timing; the letters are what the swell walks.
    expect(glyphTexts('Wanderlust')).toEqual([['W', 'a', 'n', 'd', 'e', 'r', 'l', 'u', 's', 't']])
  })

  it('leaves a Chinese character whole', () => {
    // One token per character already, so there is nothing finer to cut to — and
    // its width is what makes it hold the highlight longer than a letter.
    expect(glyphTexts('故事的小黄花')).toEqual([['故'], ['事'], ['的'], ['小'], ['黄'], ['花']])
  })

  it('keeps a grapheme cluster together', () => {
    // An accented letter is one place on the line, not a letter plus a stray
    // mark that would pulse on its own.
    const [letters] = glyphTexts('café')
    expect(letters).toEqual(['c', 'a', 'f', 'é'])
  })

  it('does not split a combining sequence', () => {
    // Grapheme segmentation, not code points: without it an accented letter
    // would be two glyphs and the second one would pulse on its own.
    const glyphs = glyphsOf({ text: 'e\u0301', weight: 1, pause: 0, script: 'latin' })
    expect(glyphs.map(glyph => glyph.text)).toEqual(['e\u0301'])
  })

  it('keeps a mark run whole', () => {
    // A comma has no beat of its own; splitting "……" into two pulses would be
    // motion the voice never made.
    const token = tokenizeLyric('再见，')[1]!
    expect(token.text).toBe('见，')
    expect(glyphsOf(token).map(glyph => glyph.text)).toEqual(['见', '，'])
  })

  it('returns a lone token as itself', () => {
    const [digit] = tokenizeLyric('4')!
    expect(glyphsOf(digit!).map(glyph => glyph.text)).toEqual(['4'])
  })

  it('answers nothing for an empty token', () => {
    expect(glyphsOf({ text: '', weight: 0, pause: 0, script: 'symbol' })).toEqual([])
  })

  it('names the script so the caller can see why a token was not split', () => {
    // `symbol` is the one branch that short-circuits the split, so the label has
    // to be right — otherwise a punctuation run would be cut into glyphs.
    expect(scriptOf('……')).toBe('symbol')
    expect(scriptOf('故事')).toBe('cjk')
    expect(scriptOf('story')).toBe('latin')
    expect(scriptOf('我爱你 baby')).toBe('mixed')
  })
})
