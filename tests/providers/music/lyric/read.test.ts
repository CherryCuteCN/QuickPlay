/**
 * Ranking the sheets a track can arrive with.
 *
 * One endpoint can serve either format without saying which, so the reader ranks
 * by what a body can *describe* rather than by which flag was set. The failure
 * this file guards against is the one that shipped once: asking for one format
 * and therefore drawing every word-timed track from line starts alone.
 */

import { describe, expect, it } from 'vitest'
import { pairTranslations, usableGloss } from '../../../../packages/providers/src/music/lyric/gloss'
import { lrcReader, parseLrc } from '../../../../packages/providers/src/music/lyric/formats/lrc'
import { lineSpanReader } from '../../../../packages/providers/src/music/lyric/formats/span'
import { isWordTimed, readSheet, usableLines } from '../../../../packages/providers/src/music/lyric/read'
import { readLyric } from '../../../../packages/providers/src/qqmusic/lyric/sheet'
import { getLyric } from '../../../../packages/providers/src/qqmusic/api/song'

const WORD_TIMED
  = '<?xml version="1.0" encoding="utf-8"?><QrcInfos><LyricInfo><Lyric_1 LyricContent="[ti:Test]\n[1000,2000]Is (1000,130)it (1130,120)so (1250,104)hard (1354,281)\n[4000,1500]And (4000,200)you\'re (4200,290)so (4490,192)weak(4682,408)\n"/></LyricInfo></QrcInfos>'

const LINE_SPANS
  = '<?xml version="1.0" encoding="utf-8"?><QrcInfos><LyricInfo><Lyric_1 LyricContent="[ti:Test]\n[5000,1200]故事的小黄花\n[8000,2000]从出生那年就飘着\n"/></LyricInfo></QrcInfos>'

const LRC = '[ti:Test]\n[00:05.76]Is it so hard to say\n[00:12.00]And you\'re so weak'

describe('readLyric', () => {
  it('prefers the word-timed sheet when the track has one', async () => {
    const sheet = await readLyric('song1', { lyric: WORD_TIMED, translation: null, encrypted: false })
    expect(sheet.format).toBe('qrc')
    expect(sheet.wordTimed).toBe(true)
    expect(sheet.lines).toHaveLength(2)
    expect(sheet.lines[0]!.words!.map(word => word.text)).toEqual(['Is ', 'it ', 'so ', 'hard '])
    expect(sheet.lines[0]!.text).toBe('Is it so hard')
  })

  it('carries the platform line end, which LRC never has', async () => {
    const sheet = await readLyric('song1', { lyric: WORD_TIMED, translation: null, encrypted: false })
    expect(sheet.lines[0]!.time).toBe(1)
    expect(sheet.lines[0]!.end).toBe(3)
  })

  it('keeps a line-timed sheet rather than dropping to LRC', async () => {
    // No words, but the sheet still says where each line ends — better than the
    // LRC fallback, so it must not be rejected for lacking word timings.
    const sheet = await readLyric('song1', { lyric: LINE_SPANS, translation: null, encrypted: false })
    expect(sheet.lines).toHaveLength(2)
    expect(sheet.lines[0]!.end).toBeCloseTo(6.2, 5)
    expect(sheet.wordTimed).toBe(false)
  })

  it('falls back to LRC when the body is not the word-timed format', async () => {
    const sheet = await readLyric('song1', { lyric: LRC, translation: null, encrypted: false })
    expect(sheet.format).toBe('lrc')
    expect(sheet.wordTimed).toBe(false)
    expect(sheet.lines).toHaveLength(2)
    expect(sheet.lines[0]!.time).toBeCloseTo(5.76, 5)
    expect(sheet.lines[0]!.end).toBeNull()
    expect(sheet.lines[0]!.words).toEqual([])
  })

  it('answers an empty sheet rather than throwing on a failed lookup', async () => {
    const sheet = await readLyric('song1', { lyric: null, translation: null, encrypted: false })
    expect(sheet.lines).toEqual([])
    expect(sheet.wordTimed).toBe(false)
    expect(sheet.format).toBe('none')
  })

  it('pairs a translation onto a word-timed sheet', async () => {
    // The two tracks share only line starts, which is what the pair uses.
    const sheet = await readLyric('song1', {
      lyric: WORD_TIMED,
      translation: '[00:01.00]真难\n[00:04.00]你太脆弱',
      encrypted: false,
    })
    expect(sheet.lines[0]!.translation).toBe('真难')
    expect(sheet.lines[1]!.translation).toBe('你太脆弱')
  })

  it('requests and aligns the QQ pronunciation track independently of the translation', async () => {
    const fetchImpl: typeof fetch = async (_url, init) => {
      expect(JSON.parse(String(init?.body))).toMatchObject({
        req_0: { param: { songMID: 'song1', qrc: 1, trans: 1, roma: 1 } },
      })
      return Response.json({
        req_0: { code: 0, data: {
          lyric: LINE_SPANS,
          trans: '[00:05.00]The little yellow flower',
          roma: '[00:08.00]cong chu sheng na nian jiu piao zhe\n[00:05.00]gu shi de xiao huang hua',
          crypt: 0,
        } },
      })
    }
    const sheet = await getLyric({ credential: null, timeoutMs: 5000, fetchImpl }, 'song1')
    expect(sheet.lines.map(({ translation, romanization }) => [translation, romanization])).toEqual([
      ['The little yellow flower', 'gu shi de xiao huang hua'],
      [null, 'cong chu sheng na nian jiu piao zhe'],
    ])
  })

  it('drops a line with neither words nor a gloss', async () => {
    const sheet = await readLyric('song1', {
      lyric: '[ti:x]\n[1000,500]\n[2000,500]Real(2000,500)',
      translation: null,
      encrypted: false,
    })
    expect(sheet.lines.map(line => line.text)).toEqual(['Real'])
  })
})

describe('readSheet', () => {
  const readers = [lineSpanReader, lrcReader]

  it('ranks a body by what it can describe, not by its format', () => {
    // The word-timed reader also understands a plain body, but a plain body
    // earns only the line rank, so the report is honest about what it found.
    const read = readSheet(LRC, { readers })
    expect(read.format).toBe('lrc')
    expect(isWordTimed(read.lines)).toBe(false)
  })

  it('lets a higher-ranked reader win when both understand the body', () => {
    // A line-timed sheet of the word-timed family says where lines stop, so it
    // outranks the LRC reader even though it carries no words.
    const read = readSheet(LINE_SPANS, { readers })
    expect(read.format).toBe('qrc')
    expect(read.lines[0]!.end).toBeCloseTo(6.2, 5)
  })

  it('keeps the earlier reader on a tie', () => {
    // Preferences between two formats that describe the same amount are the
    // provider's to state, which is the order of the list.
    const read = readSheet(LRC, { readers: [lrcReader, lrcReader] })
    expect(read.format).toBe('lrc')
  })

  it('answers nothing for a body no reader understands', () => {
    expect(readSheet('not a sheet at all', { readers }).lines).toEqual([])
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

  it('reads a line through whatever field its format names', () => {
    // Formats disagree on the field name; the accessor is why this needs no
    // reshaping pass.
    const paired = pairTranslations([{ start: 1 }], [{ time: 1, text: 'a' }], line => line.start)
    expect(paired).toEqual(['a'])
  })
})

describe('usableGloss', () => {
  it('drops the `//` placeholder the platform writes for a blank slot', () => {
    expect(usableGloss('//')).toBeNull()
    expect(usableGloss('  ')).toBeNull()
    expect(usableGloss('real')).toBe('real')
  })
})

describe('parseLrc', () => {
  it('applies the sheet\'s own offset tag', () => {
    expect(parseLrc('[offset:500]\n[00:01.00]late')[0]!.timeMs).toBe(1500)
  })

  it('emits one line per stamp on a repeated line', () => {
    // A chorus written once in the body is drawn at each of its positions.
    const lines = parseLrc('[00:10.00][00:40.00]chorus')
    expect(lines.map(line => line.timeMs)).toEqual([10_000, 40_000])
  })
})

describe('usableLines', () => {
  it('keeps a line that has only a translation', () => {
    // The platform splits some originals into two translated lines; losing the
    // half with no timestamp of its own would be losing readable text.
    const kept = usableLines([
      { time: 1, text: 'original', translation: null },
      { time: 2, text: '', translation: 'second' },
      { time: 3, text: '', translation: null },
      { time: -1, text: 'before the track', translation: null },
    ])
    expect(kept.map(line => line.time)).toEqual([1, 2])
  })
})
