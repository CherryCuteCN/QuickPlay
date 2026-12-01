/**
 * The line-only sheet: `[mm:ss.xx]text`, one timestamp per line.
 *
 * LRC is the lowest common denominator — it says where a line starts and
 * nothing else, no end and no words — but nearly every platform can produce it,
 * which is why it is the fallback reader rather than a platform reader. It also
 * carries a second language as a *separate* body with its own timestamps, so the
 * gloss join is the caller's job (see `../gloss`).
 */

import type { SheetLine } from '../model'
import { READER_RANK, type SheetReader } from '../read'

/** A line as the body declares it, before anything is joined to it. */
export interface TimedText {
  timeMs: number
  text: string
}

const TIMESTAMP = /\[(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)\]/g
const OFFSET = /\[offset:\s*(-?\d+)\s*\]/i

/**
 * Parses an LRC body into timed lines.
 *
 * Metadata tags (`[ti:]`, `[ar:]`, `[offset:]`) fall out for free: they carry no
 * `mm:ss` timestamp, so the stamp scan skips them. A line with several stamps —
 * a repeated chorus written once — yields one entry per stamp, which is what the
 * view needs to light it up twice.
 */
export function parseLrc(source: string | null): TimedText[] {
  if (!source)
    return []
  const offsetMs = Number(source.match(OFFSET)?.[1] ?? 0)
  const lines: TimedText[] = []
  for (const rawLine of source.split(/\r?\n/)) {
    const stamps: number[] = []
    for (const match of rawLine.matchAll(TIMESTAMP)) {
      const minutes = Number(match[1])
      const seconds = Number(match[2])
      stamps.push(minutes * 60_000 + Math.round(seconds * 1000))
    }
    if (stamps.length === 0)
      continue
    const text = rawLine.replace(TIMESTAMP, '').trim()
    for (const stamp of stamps)
      lines.push({ timeMs: Math.max(0, stamp + offsetMs), text })
  }
  return lines
}

/**
 * The LRC reader.
 *
 * A multi-stamp line is emitted once per stamp, which is how a chorus written
 * once in the body is drawn at each of its positions.
 */
export const lrcReader: SheetReader = {
  format: 'lrc',
  rank: READER_RANK.line,
  read(body: string): SheetLine[] {
    return parseLrc(body).map(line => ({
      start: line.timeMs / 1000,
      end: null,
      text: line.text,
      words: [],
    }))
  },
}
