/**
 * Reading the `[start,duration]` word-timed sheet.
 *
 * The format writes a word's text *before* the timing token that describes it,
 * so the cases here are mostly about that order: a parser that reads tags first
 * and text second loses a word on every line, and one that splits on whitespace
 * loses the spaces the sheet deliberately attaches to the end of a word.
 */

import { describe, expect, it } from 'vitest'
import { parseSheetBody, unwrapBody } from '../../../../packages/providers/src/music/lyric/formats/span'

/** The envelope the endpoint actually serves, trimmed to two lines. */
const SHEET = `<?xml version="1.0" encoding="utf-8"?>
<QrcInfos>
<QrcHeadInfo SaveTime="269" Version="100"/>
<LyricInfo LyricCount="1">
<Lyric_1 LyricType="1" LyricContent="[ti:晴天]
[ar:周杰伦]
[offset:0]
[1000,2000]Is (1000,130)it (1130,120)so (1250,104)hard (1354,281)to (1635,277)say(1912,193)
[4000,1500]故(4000,250)事(4250,250)的(4500,250)
"/>
</LyricInfo>
</QrcInfos>`

describe('unwrapBody', () => {
  it('pulls the body out of the LyricContent attribute', () => {
    const body = unwrapBody(SHEET)
    expect(body.startsWith('[ti:晴天]')).toBe(true)
    expect(body).toContain('[1000,2000]Is')
    expect(body).not.toContain('<QrcInfos>')
  })

  it('decodes the entities an attribute forces on the body', () => {
    // The body lives inside an attribute, so a literal quote or ampersand in a
    // lyric arrives escaped. Leaving them escaped would print `&quot;` on screen.
    const body = unwrapBody('<Lyric_1 LyricContent="[0,10]&quot;Hi&quot; &amp; bye"/>')
    expect(body).toBe('[0,10]"Hi" & bye')
  })

  it('passes a body that is already bare straight through', () => {
    // A cached or hand-written sheet may skip the envelope entirely.
    expect(unwrapBody('[0,10]Hi')).toBe('[0,10]Hi')
  })

  it('decodes a numeric entity', () => {
    expect(unwrapBody('<Lyric_1 LyricContent="[0,10]&#39;Hi&#x27;"/>')).toBe('[0,10]\'Hi\'')
  })
})

describe('parseSheetBody', () => {
  const lines = parseSheetBody(SHEET)

  it('drops the header block and keeps only timed lines', () => {
    expect(lines).toHaveLength(2)
    expect(lines.every(line => line.start >= 0)).toBe(true)
  })

  it('reads the line header as seconds', () => {
    expect(lines[0]!.start).toBe(1)
    expect(lines[0]!.end).toBe(3)
    expect(lines[1]!.start).toBe(4)
  })

  it('attaches each word to the timing that follows it', () => {
    // This is the format's one trap: the text comes first.
    const words = lines[0]!.words
    expect(words.map(word => word.text)).toEqual(['Is ', 'it ', 'so ', 'hard ', 'to ', 'say'])
    expect(words[0]!.start).toBe(1)
    expect(words[0]!.end).toBeCloseTo(1.13, 5)
    expect(words[5]!.start).toBeCloseTo(1.912, 5)
    expect(words[5]!.end).toBeCloseTo(2.105, 5)
  })

  it('puts every word inside its own line', () => {
    for (const line of lines) {
      for (const word of line.words) {
        expect(word.start).toBeGreaterThanOrEqual(line.start)
        expect(word.end).toBeGreaterThanOrEqual(word.start)
      }
    }
  })

  it('rebuilds the line text from its words', () => {
    // The sheet splits words the way a singer breathes, but the view draws one
    // string — so the pieces are joined and the result trimmed of the trailing
    // space the last word carries.
    expect(lines[0]!.text).toBe('Is it so hard to say')
    expect(lines[1]!.text).toBe('故事的')
    expect(lines[1]!.text.length).toBe(3)
  })

  it('keeps a Chinese line glyph by glyph', () => {
    expect(lines[1]!.words.map(word => word.text)).toEqual(['故', '事', '的'])
    expect(lines[1]!.words[1]!.start).toBeCloseTo(4.25, 5)
  })

  it('reads a word whose text contains a bracket', () => {
    // `(` is only a marker when digits follow it; a lyric can print one.
    const [line] = parseSheetBody('[0,1000]((0,100)sad(100,100))(200,100)')
    expect(line!.words.map(word => word.text)).toEqual(['(', 'sad', ')'])
  })

  it('accepts a three-field timing marker', () => {
    // Some sheets carry a trailing field. Dropping the word over it would lose
    // a whole syllable, so the extra field is ignored instead.
    const [line] = parseSheetBody('[0,1000]Hi(0,500,0)there(500,500,0)')
    expect(line!.words.map(word => word.text)).toEqual(['Hi', 'there'])
    expect(line!.words[0]!.end).toBe(0.5)
  })

  it('keeps a line that has a span but no words', () => {
    // A line-timed QRC still knows where the line ends, which is more than LRC
    // says — the word list is simply empty.
    const [line] = parseSheetBody('[5000,1200]故事的小黄花')
    expect(line!.start).toBe(5)
    expect(line!.end).toBeCloseTo(6.2, 5)
    expect(line!.text).toBe('故事的小黄花')
    expect(line!.words).toEqual([])
  })

  it('orders a sheet that arrived out of order', () => {
    const out = parseSheetBody('[5000,100]Second(5000,100)\n[1000,100]First(1000,100)')
    expect(out.map(line => line.text)).toEqual(['First', 'Second'])
  })

  it('answers with nothing for a body that has no timed lines', () => {
    expect(parseSheetBody('[ti:Only a header]')).toEqual([])
    expect(parseSheetBody('')).toEqual([])
  })
})
