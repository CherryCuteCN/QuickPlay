/**
 * Reading a lyric line for its beats.
 *
 * These cases are the ones a character count gets wrong, which is the whole
 * reason this module exists: Chinese and English lines of the same length are
 * not the same length in seconds, a held "……" is time with no characters, and
 * "don't" is one word rather than five letters.
 */

import { describe, expect, it } from 'vitest'
import { scriptOf, tokenizeLyric, weighLyric } from '../../packages/lyrics/src/script'

describe('scriptOf', () => {
  it('names the writing system a line is in', () => {
    expect(scriptOf('故事的小黄花')).toBe('cjk')
    expect(scriptOf('Story of a little yellow flower')).toBe('latin')
    expect(scriptOf('我爱你 baby')).toBe('mixed')
  })

  it('calls a line with nothing to sing a symbol line', () => {
    // An instrumental marker is printed on the sheet but never performed.
    expect(scriptOf('♪♪♪')).toBe('symbol')
    expect(scriptOf('……')).toBe('symbol')
  })
})

describe('weighLyric', () => {
  it('counts one beat per Chinese glyph', () => {
    const weight = weighLyric('故事的小黄花')
    expect(weight.syllables).toBe(6)
    expect(weight.beats).toBe(0)
    expect(weight.weight).toBe(6)
  })

  it('counts English syllables, not letters or words', () => {
    // Six words across a long line where the Chinese equivalent would be ~9.
    const weight = weighLyric("I've been waiting for you")
    expect(weight.syllables).toBe(6)
  })

  it('keeps "don’t" and "love" at the beats they are sung at', () => {
    // The silent final "e" closes the vowel run; a naive count says two.
    expect(weighLyric('love').syllables).toBe(1)
    expect(weighLyric("don't").syllables).toBe(1)
    // The known error of the heuristic, asserted so a change to it is deliberate.
    expect(weighLyric('every').syllables).toBe(3)
  })

  it('charges punctuation as air after the note, not as a slower word', () => {
    const plain = weighLyric('再见')
    const marked = weighLyric('再见，')
    expect(marked.syllables).toBe(plain.syllables)
    expect(marked.beats).toBeCloseTo(0.25, 5)
    expect(marked.weight).toBeGreaterThan(plain.weight)
  })

  it('prices a held tail above a comma', () => {
    const comma = weighLyric('晚安，').beats
    const ellipsis = weighLyric('晚安……').beats
    const stop = weighLyric('晚安。').beats
    expect(ellipsis).toBeGreaterThan(stop)
    expect(stop).toBeGreaterThan(comma)
  })

  it('charges one breath for a run of the same mark', () => {
    expect(weighLyric('晚安……').beats).toBe(weighLyric('晚安…').beats)
    expect(weighLyric('走吧！！').beats).toBe(weighLyric('走吧！').beats)
  })

  it('reads digits one at a time', () => {
    expect(weighLyric('2024').syllables).toBe(4)
  })

  it('weighs a mixed line by both halves', () => {
    const weight = weighLyric('我爱你 baby')
    // Three glyphs plus the two syllables of "baby".
    expect(weight.syllables).toBe(5)
  })

  it('weighs nothing to sing as nothing', () => {
    expect(weighLyric('♪♪').weight).toBe(0)
    expect(weighLyric('   ').weight).toBe(0)
  })
})

describe('tokenizeLyric', () => {
  it('reveals a Chinese line glyph by glyph', () => {
    const tokens = tokenizeLyric('故事的小黄花')
    expect(tokens.map(token => token.text)).toEqual(['故', '事', '的', '小', '黄', '花'])
  })

  it('reveals an English line word by word', () => {
    const tokens = tokenizeLyric("I've been waiting")
    expect(tokens.map(token => token.text)).toEqual(["I've", 'been', 'waiting'])
    expect(tokens.map(token => token.weight)).toEqual([1, 1, 2])
  })

  it('folds a trailing mark into the note before it', () => {
    // The comma is breathed after "见", so it belongs to that note's token.
    const tokens = tokenizeLyric('再见，')
    expect(tokens).toHaveLength(2)
    expect(tokens[1]!.text).toBe('见，')
    expect(tokens[1]!.weight).toBe(1)
    expect(tokens[1]!.pause).toBeCloseTo(0.25, 5)
  })

  it('keeps an opening mark as its own held silence', () => {
    // A leading "……" has no note to attach to, and dropping it would make the
    // reveal finish before the line's own duration is spent.
    const tokens = tokenizeLyric('……晚安')
    expect(tokens[0]!.text).toBe('……')
    expect(tokens[0]!.pause).toBeGreaterThan(0)
  })

  it('keeps token weights summing to the line weight', () => {
    // The reveal is scaled by these numbers, so a mismatch would mean the line
    // finishes early (or late) every single time.
    for (const text of ['故事的小黄花，', 'Goodnight, my love……', '我爱你 baby！', '2024 年的夏天']) {
      const weight = weighLyric(text)
      const total = tokenizeLyric(text).reduce((sum, token) => sum + token.weight + token.pause, 0)
      expect(total).toBeCloseTo(weight.weight, 5)
    }
  })

  it('drops whitespace, which is layout rather than a beat', () => {
    const tokens = tokenizeLyric('故事 的 小黄花')
    expect(tokens.map(token => token.text)).toEqual(['故', '事', '的', '小', '黄', '花'])
  })
})
