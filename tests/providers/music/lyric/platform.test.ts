/**
 * Adding a platform to the lyric layer.
 *
 * The point of the neutral reader is that a new platform is one `SheetReader`
 * and one line of registration — not a change to the view, and not a change to
 * the ranking. This file is that claim written as a test: a made-up format with
 * its own shape, its own syntax, and its own way of writing a word's timing,
 * plugged in without touching anything that already existed.
 */

import { describe, expect, it } from 'vitest'
import { lrcReader } from '../../../../packages/providers/src/music/lyric/formats/lrc'
import { lineSpanReader } from '../../../../packages/providers/src/music/lyric/formats/span'
import type { SheetLine } from '../../../../packages/providers/src/music/lyric/model'
import { READER_RANK, readSheet, usableLines, type SheetReader } from '../../../../packages/providers/src/music/lyric/read'

/**
 * A made-up "YRC-like" body: JSON lines, each with a start and a per-word list.
 *
 * Deliberately nothing like the two shipped formats — different container,
 * different field names, milliseconds instead of seconds — because the reader
 * interface is only proven by a format that shares no code with the others.
 */
const YRC_READER: SheetReader = {
  format: 'yrc',
  rank: READER_RANK.word,
  read(body: string): SheetLine[] {
    let parsed: unknown
    try {
      parsed = JSON.parse(body)
    }
    catch {
      // Another format's body: decline rather than throw. Every reader is tried
      // against every body, so this contract is what makes the pipeline total.
      return []
    }
    if (!Array.isArray(parsed))
      return []
    return parsed.flatMap((row) => {
      if (!row || typeof row !== 'object')
        return []
      const line = row as { start?: unknown, ms?: unknown, text?: unknown, words?: unknown }
      if (typeof line.start !== 'number' || typeof line.text !== 'string')
        return []
      const words = Array.isArray(line.words)
        ? line.words.flatMap((word) => {
            if (!word || typeof word !== 'object')
              return []
            const item = word as { text?: unknown, at?: unknown, to?: unknown }
            if (typeof item.text !== 'string' || typeof item.at !== 'number')
              return []
            const end = typeof item.to === 'number' ? item.to : item.at
            return [{ text: item.text, start: item.at / 1000, end: end / 1000 }]
          })
        : []
      return [{
        start: line.start / 1000,
        end: typeof line.ms === 'number' ? (line.start + line.ms) / 1000 : null,
        text: line.text,
        words,
      }]
    })
  },
}

const YRC = JSON.stringify([
  { start: 1000, ms: 2000, text: 'Is it', words: [{ text: 'Is', at: 1000, to: 1130 }, { text: 'it', at: 1130, to: 1250 }] },
  { start: 4000, ms: 1000, text: 'And you' },
])

describe('a new platform', () => {
  it('reads through its own reader with no change to the pipeline', () => {
    const read = readSheet(YRC, { readers: [YRC_READER, lineSpanReader, lrcReader] })
    expect(read.format).toBe('yrc')
    expect(read.lines).toHaveLength(2)
    expect(read.lines[0]!.time).toBe(1)
    expect(read.lines[0]!.end).toBe(3)
    expect(read.lines[0]!.words!.map(word => word.text)).toEqual(['Is', 'it'])
    expect(read.lines[0]!.words![1]!.end).toBeCloseTo(1.25, 5)
  })

  it('joins a translation in a different format', () => {
    // The gloss track on this imaginary platform is plain LRC — which is exactly
    // the case the shared reader list exists for: the two tracks do not have to
    // be the same format.
    const read = readSheet(YRC, {
      readers: [YRC_READER, lineSpanReader, lrcReader],
      translation: '[00:01.00]真难\n[00:04.00]你太脆弱',
    })
    expect(read.lines.map(line => line.translation)).toEqual(['真难', '你太脆弱'])
  })

  it('loses to a richer format and wins over a poorer one', () => {
    // A body of this format with no words still says where lines stop, so it
    // outranks plain LRC but cannot claim the word rank it did not earn.
    const untimed = JSON.stringify([{ start: 1000, ms: 2000, text: 'no words' }])
    expect(readSheet(untimed, { readers: [YRC_READER, lrcReader] }).format).toBe('yrc')

    const worded = readSheet(YRC, { readers: [YRC_READER, lrcReader] })
    expect(worded.format).toBe('yrc')
    expect(worded.lines[0]!.words!.length).toBe(2)
  })

  it('declines another format\'s body instead of throwing', () => {
    // The pipeline tries every reader against every body, so a reader that threw
    // on foreign input would take the whole sheet down.
    expect(YRC_READER.read('[00:01.00]plain lrc')).toEqual([])
    expect(readSheet('[00:01.00]plain lrc', { readers: [YRC_READER, lrcReader] }).format).toBe('lrc')
  })

  it('still filters through the shared cleanup', () => {
    const rows = readSheet(JSON.stringify([
      { start: 1000, text: 'kept' },
      { start: 2000, text: '   ' },
      { start: -5, text: 'before the track' },
    ]), { readers: [YRC_READER] })
    expect(usableLines(rows.lines).map(line => line.text)).toEqual(['kept'])
  })
})
