/**
 * Reading a lyric body, whichever format the platform served.
 *
 * A provider does not get to choose its format: QQ answers QRC when it timed the
 * words and LRC when it did not, and it answers both from one endpoint without
 * saying which is coming. So the reader is a *pipeline* rather than a switch —
 * a series of format readers, ranked by how much they can describe, each one
 * declining bodies it does not understand:
 *
 * 1. word-timed, per-line spans — the most a sheet can say;
 * 2. line-timed, per-line spans — still says where each line stops;
 * 3. line starts only — the plain LRC case.
 *
 * Reading by content rather than by flag is what makes adding a platform cheap:
 * a new format is one reader pushed into the list, and the ranking is a policy
 * that does not need to know any format's name.
 */

import { pairTranslations, usableGloss, type GlossLine } from './gloss'
import type { LyricLine, SheetLine } from './model'

/**
 * One format reader.
 *
 * A reader is deliberately tiny and total: it takes a body and returns the lines
 * it found, or an empty array when the body is not its format. It must not throw
 * on another format's input — every reader is tried against every body.
 */
export interface SheetReader {
  /** Format name, surfaced on the sheet for diagnostics. */
  readonly format: string
  /**
   * How much this reader can describe. Higher wins.
   *
   * Scored on capability, not on the reader: a QRC body with no word timings is
   * still better than LRC, because it says where each line ends.
   */
  readonly rank: number
  read(body: string): SheetLine[]
}

/** How a parsed body is ranked. Exported so a provider can add its own reader on the same scale. */
export const READER_RANK = {
  /** Line starts only. */
  line: 1,
  /** Line starts and ends, no words. */
  span: 2,
  /** Per-word windows. */
  word: 3,
} as const

/**
 * Ranks one reader's output by what the lines it actually found can describe.
 *
 * The reader's own `rank` is a ceiling; a body that turned out to be line-timed
 * cannot claim the word rank just because its format supports word timings. This
 * is why the rank is measured from the lines as well.
 */
function earnedRank(reader: SheetReader, lines: readonly SheetLine[]): number {
  const worded = lines.some(line => line.words.length > 0)
  if (worded)
    return Math.min(reader.rank, READER_RANK.word)
  const spanned = lines.some(line => line.end !== null && line.end > line.start)
  if (spanned)
    return Math.min(reader.rank, READER_RANK.span)
  return Math.min(reader.rank, READER_RANK.line)
}

export interface ReadOptions {
  /** The translation track, in any format the readers understand, or null. */
  translation?: string | null
  /** The pronunciation track, in any format the readers understand. */
  romanization?: string | null
  /** Ordered readers. First match at the highest rank wins. */
  readers: readonly SheetReader[]
}

export interface ReadResult {
  format: string
  lines: LyricLine[]
}

/**
 * Reads one body with the best reader that understands it, then joins the glosses.
 *
 * Ranking happens on the reader's *output*, so an untimed body served in a
 * word-capable format still loses to nothing — it simply scores what it earned.
 * Ties keep the earlier reader in the list, which is how a provider states its
 * preference between two formats that describe the same amount.
 */
export function readSheet(body: string, options: ReadOptions): ReadResult {
  let best: { format: string, rank: number, lines: SheetLine[] } | null = null
  for (const reader of options.readers) {
    const lines = reader.read(body)
    if (lines.length === 0)
      continue
    const rank = earnedRank(reader, lines)
    if (!best || rank > best.rank)
      best = { format: reader.format, rank, lines }
  }
  if (!best)
    return { format: 'none', lines: [] }

  const lines = best.lines.slice().sort((left, right) => left.start - right.start)
  const startOf = (line: SheetLine) => line.start
  const translations = pairTranslations(lines, readGlosses(options.translation, options.readers), startOf)
  const romanizations = pairTranslations(lines, readGlosses(options.romanization, options.readers), startOf)
  return {
    format: best.format,
    lines: lines.map((line, index) => {
      const romanization = romanizations[index]
      return {
        time: line.start,
        text: line.text,
        translation: translations[index] ?? null,
        ...(romanization ? { romanization } : {}),
        end: line.end,
        words: line.words,
      }
    }),
  }
}

/**
 * Text and timestamps from a supplemental track.
 *
 * Supplemental tracks go through the same readers as the original. Only the
 * line starts and text are needed for pairing.
 */
function readGlosses(body: string | null | undefined, readers: readonly SheetReader[]): GlossLine[] {
  if (!body)
    return []
  let best: SheetLine[] = []
  let bestCount = 0
  for (const reader of readers) {
    const lines = reader.read(body)
    if (lines.length > bestCount) {
      best = lines
      bestCount = lines.length
    }
  }
  const out: GlossLine[] = []
  for (const line of best) {
    const text = usableGloss(line.text)
    if (text)
      out.push({ time: line.start, text })
  }
  return out.sort((left, right) => left.time - right.time)
}

/**
 * Drops what a view can draw nothing for.
 *
 * A line with neither words nor a gloss is a marker the platform printed for
 * itself, and a line timed before the track starts cannot be placed at all.
 * Every provider needs this filter, so it lives with the pipeline rather than
 * being re-written per platform.
 */
export function usableLines(lines: readonly LyricLine[]): LyricLine[] {
  return lines.filter((line) => {
    if (!Number.isFinite(line.time) || line.time < 0)
      return false
    return line.text.trim().length > 0
      || usableGloss(line.translation) !== null
      || usableGloss(line.romanization) !== null
  })
}

/** True when any line carries a word window. */
export function isWordTimed(lines: readonly LyricLine[]): boolean {
  return lines.some(line => (line.words?.length ?? 0) > 0)
}
