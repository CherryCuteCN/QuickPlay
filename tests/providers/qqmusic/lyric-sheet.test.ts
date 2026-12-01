/**
 * Ranking the sheets a track can arrive with.
 *
 * The endpoint serves one body and two formats: QRC when the platform timed the
 * words, LRC when it did not, both inside the same encrypted envelope. The
 * failure this file guards against is the one that shipped — asking for LRC and
 * therefore drawing every word-timed track from line starts alone.
 */

import { describe, expect, it } from 'vitest'
import { linesFromLrc, pairTranslations, translationLines } from '../../../packages/providers/src/qqmusic/lyric/lrc'
import { readLyric } from '../../../packages/providers/src/qqmusic/lyric/sheet'

const QRC =
  '<?xml version="1.0" encoding="utf-8"?><QrcInfos><LyricInfo><Lyric_1 LyricContent="[ti:Test]\n[1000,2000]Is (1000,130)it (1130,120)so (1250,104)hard (1354,281)\n[4000,1500]And (4000,200)you\'re (4200,290)so (4490,192)weak(4682,408)\n"/></LyricInfo></QrcInfos>'

const LINE_ONLY_QRC =
  '<?xml version="1.0" encoding="utf-8"?><QrcInfos><LyricInfo><Lyric_1 LyricContent="[ti:Test]\n[5000,1200]故事的小黄花\n[8000,2000]从出生那年就飘着\n"/></LyricInfo></QrcInfos>'

const LRC = '[ti:Test]\n[00:05.76]Is it so hard to say\n[00:12.00]And you\'re so weak'

describe('readLyric', () => {
  it('prefers the word-timed sheet when the track has one', async () => {
    const sheet = await readLyric({ lyric: QRC, translation: null, encrypted: false })
    expect(sheet.wordTimed).toBe(true)
    expect(sheet.lines).toHaveLength(2)
    expect(sheet.lines[0]!.words.map(word => word.text)).toEqual(['Is ', 'it ', 'so ', 'hard '])
    expect(sheet.lines[0]!.text).toBe('Is it so hard')
  })

  it('carries the platform line end, which LRC never has', async () => {
    const sheet = await readLyric({ lyric: QRC, translation: null, encrypted: false })
    expect(sheet.lines[0]!.time).toBe(1)
    expect(sheet.lines[0]!.end).toBe(3)
  })

  it('keeps a line-timed QRC rather than dropping to LRC', async () => {
    // No words, but the sheet still says where each line ends — better than the
    // LRC fallback, so it must not be rejected for lacking word timings.
    const sheet = await readLyric({ lyric: LINE_ONLY_QRC, translation: null, encrypted: false })
    expect(sheet.lines).toHaveLength(2)
    expect(sheet.lines[0]!.end).toBeCloseTo(6.2, 5)
    expect(sheet.wordTimed).toBe(false)
  })

  it('falls back to LRC when the body is not QRC at all', async () => {
    const sheet = await readLyric({ lyric: LRC, translation: null, encrypted: false })
    expect(sheet.wordTimed).toBe(false)
    expect(sheet.lines).toHaveLength(2)
    expect(sheet.lines[0]!.time).toBeCloseTo(5.76, 5)
    expect(sheet.lines[0]!.end).toBeNull()
    expect(sheet.lines[0]!.words).toEqual([])
  })

  it('answers an empty sheet rather than throwing on a failed lookup', async () => {
    const sheet = await readLyric({ lyric: null, translation: null, encrypted: false })
    expect(sheet.lines).toEqual([])
    expect(sheet.wordTimed).toBe(false)
  })

  it('pairs a translation onto a word-timed sheet', async () => {
    // The two tracks share only line starts, which is what the pair uses.
    const sheet = await readLyric({
      lyric: QRC,
      translation: '[00:01.00]真难\n[00:04.00]你太脆弱',
      encrypted: false,
    })
    expect(sheet.lines[0]!.translation).toBe('真难')
    expect(sheet.lines[1]!.translation).toBe('你太脆弱')
  })

  it('drops a line with neither words nor a gloss', async () => {
    const sheet = await readLyric({
      lyric: '[ti:x]\n[1000,500]\n[2000,500]Real(2000,500)',
      translation: null,
      encrypted: false,
    })
    expect(sheet.lines.map(line => line.text)).toEqual(['Real'])
  })
})

describe('pairTranslations', () => {
  const source = (times: number[]) => times.map(time => ({ time }))

  it('pairs a line with the translation at its own timestamp', () => {
    const paired = pairTranslations(source([1, 2]), [{ time: 1, text: 'a' }, { time: 2, text: 'b' }], line => line.time)
    expect(paired).toEqual(['a', 'b'])
  })

  it('tolerates the centisecond rounding the two tracks do independently', () => {
    // The word-timed track is millisecond-accurate and the translation track is
    // not, so an exact match would pair almost nothing.
    const paired = pairTranslations(source([34.059, 37.765]), [{ time: 34.05, text: 'a' }, { time: 37.76, text: 'b' }], line => line.time)
    expect(paired).toEqual(['a', 'b'])
  })

  it('leaves a line unglossed rather than stealing its neighbour\'s', () => {
    // A loose tolerance here would shift every remaining line by one, which is
    // worse than a missing gloss.
    const paired = pairTranslations(source([1, 2, 3]), [{ time: 1, text: 'a' }, { time: 3, text: 'c' }], line => line.time)
    expect(paired).toEqual(['a', null, 'c'])
  })

  it('consumes each translation once', () => {
    const paired = pairTranslations(source([1, 1.01]), [{ time: 1, text: 'only' }], line => line.time)
    expect(paired).toEqual(['only', null])
  })

  it('reads QRC lines through their own field name', () => {
    // QRC calls it `start`, every other sheet calls it `time`; the accessor is
    // why this needs no reshaping pass.
    const paired = pairTranslations([{ start: 1 }], [{ time: 1, text: 'a' }], line => line.start)
    expect(paired).toEqual(['a'])
  })
})

describe('translationLines', () => {
  it('drops the `//` placeholder the platform writes for a blank slot', () => {
    const lines = translationLines('[00:01.00]//\n[00:02.00]real\n[00:03.00]')
    expect(lines).toEqual([{ time: 2, text: 'real' }])
  })
})

describe('linesFromLrc', () => {
  it('keeps a translation line that has no original of its own', () => {
    // The platform splits some originals into two translated lines; losing the
    // half with no timestamp of its own would be losing readable text.
    const lines = linesFromLrc('[00:01.00]original', '[00:01.00]first\n[00:02.00]second')
    expect(lines.map(line => line.translation)).toEqual(['first', 'second'])
    expect(lines[1]!.text).toBe('')
  })

  it('applies the sheet\'s own offset tag', () => {
    expect(linesFromLrc('[offset:500]\n[00:01.00]late', null)[0]!.time).toBeCloseTo(1.5, 5)
  })
})
