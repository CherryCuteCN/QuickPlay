/**
 * The line-timed sheet, and the pairing that gives it a second language.
 *
 * LRC is the fallback format: `[mm:ss.xx]text` per line, nothing inside the line.
 * QQ ships the translation track as its own LRC body with its own timestamps, so
 * a second language is a *join*, not a field — and the join is the only part of
 * this that needs care, because the two tracks are timestamped independently to
 * the centisecond and one of them may skip lines the other has.
 */

import type { QQMusicLyricLine } from '../types'

/** A line as the LRC body declares it, before translation pairing. */
export interface TimedText {
  timeMs: number
  text: string
}

const TIMESTAMP = /\[(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)\]/g
const OFFSET = /\[offset:\s*(-?\d+)\s*\]/i

/** QQ writes `//` where a timestamp has no translation at all. */
export function usableTranslation(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed || trimmed === '//') return null
  return trimmed
}

/** Parse an LRC body into timed lines. Metadata tags (`[ti:]`, `[ar:]`, …) are dropped. */
export function parseLrc(source: string | null): TimedText[] {
  if (!source) return []
  const offsetMs = Number(source.match(OFFSET)?.[1] ?? 0)
  const lines: TimedText[] = []
  for (const rawLine of source.split(/\r?\n/)) {
    const stamps: number[] = []
    for (const match of rawLine.matchAll(TIMESTAMP)) {
      const minutes = Number(match[1])
      const seconds = Number(match[2])
      stamps.push(minutes * 60_000 + Math.round(seconds * 1000))
    }
    if (stamps.length === 0) continue
    const text = rawLine.replace(TIMESTAMP, '').trim()
    for (const stamp of stamps) {
      lines.push({ timeMs: Math.max(0, stamp + offsetMs), text })
    }
  }
  return lines
}

/** A translation line with the words it will lend, in start order. */
export interface TranslationLine {
  time: number
  text: string
}

/**
 * How far apart two tracks may be and still describe the same line, in seconds.
 *
 * Both sheets are stamped from the same performance, so a pair is usually within
 * a few milliseconds — this is not a guess, it is the centisecond rounding the
 * two bodies do independently. It stays tight on purpose: a loose tolerance would
 * let a line with no translation steal its neighbour's, which shifts every
 * remaining line by one and is far worse than a missing gloss.
 */
const PAIR_TOLERANCE = 0.15

/**
 * Pairs translations with the lines they translate.
 *
 * The cursor only ever moves forward, so a sheet whose tracks are both in order
 * pairs in one pass. Each line takes the nearest unconsumed translation within
 * {@link PAIR_TOLERANCE}; anything further away means the platform had nothing
 * for that line, and the cursor stays put for the next one.
 *
 * `startOf` is passed in rather than assumed because the two sheet formats name
 * the field differently — QRC lines say `start`, everything else says `time` —
 * and a shared accessor is cheaper than reshaping a whole sheet to pair it.
 */
export function pairTranslations<T>(
  lines: readonly T[],
  translations: readonly TranslationLine[],
  startOf: (line: T) => number,
): Array<string | null> {
  const paired: Array<string | null> = []
  let cursor = 0
  for (const line of lines) {
    const time = startOf(line)
    while (cursor < translations.length && translations[cursor]!.time < time - PAIR_TOLERANCE)
      cursor += 1

    const candidate = translations[cursor]
    if (candidate && Math.abs(candidate.time - time) <= PAIR_TOLERANCE) {
      paired.push(candidate.text)
      cursor += 1
      continue
    }
    paired.push(null)
  }
  return paired
}

/** Translation lines with the empty and `//` placeholders already dropped. */
export function translationLines(source: string | null): TranslationLine[] {
  const out: TranslationLine[] = []
  for (const line of parseLrc(source)) {
    const text = usableTranslation(line.text)
    if (text) out.push({ time: line.timeMs / 1000, text })
  }
  return out
}

/**
 * Builds the line list from a plain LRC body and its translation track.
 *
 * A translation line with no original of its own is kept rather than dropped:
 * the platform sometimes splits a long original line into two translated ones,
 * and losing the half that has no timestamp of its own would be losing text the
 * listener can read. It becomes a line with no words and only a gloss.
 */
export function linesFromLrc(body: string | null, translation: string | null): QQMusicLyricLine[] {
  const original = parseLrc(body)
  const translated = new Map<number, string[]>()
  for (const line of parseLrc(translation)) {
    const text = usableTranslation(line.text)
    if (!text) continue
    const bucket = translated.get(line.timeMs)
    if (bucket) bucket.push(text)
    else translated.set(line.timeMs, [text])
  }

  const lines: QQMusicLyricLine[] = original.map((line) => {
    const bucket = translated.get(line.timeMs)
    const paired = bucket?.shift() ?? null
    if (bucket && bucket.length === 0) translated.delete(line.timeMs)
    return {
      time: line.timeMs / 1000,
      text: line.text,
      translation: paired,
      end: null,
      words: [],
    }
  })

  for (const [timeMs, texts] of translated) {
    for (const text of texts) {
      lines.push({ time: timeMs / 1000, text: '', translation: text, end: null, words: [] })
    }
  }
  lines.sort((left, right) => left.time - right.time)
  return lines
}
