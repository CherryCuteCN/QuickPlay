/**
 * Cleaning a provider sheet into the lines the planner can work with.
 *
 * Providers hand over a list that is nearly, but not quite, what a plan can be
 * built from: out of order, doubled when a translation track was merged in,
 * carrying the credits block, and with word timings that occasionally land
 * outside their own line. Every one of those is fixed here, once, so the
 * planner reads a list it can trust.
 */

import { weighLyric } from '../script'
import type { LyricScript } from '../script'
import type { LyricSourceLine, LyricSourceWord } from './model'
import { finiteOrNull } from './numbers'

/**
 * Lyric lines that describe the song rather than sing it.
 *
 * Every provider's track opens with a credits block (`作词：…`, `Producer: …`).
 * The lines are short and evenly spaced, so they pull a measured tempo fast, and
 * they are not performed, so they should not be revealed at all. Mirrors the
 * filter the providers package applies when deriving a chorus point.
 */
const CREDIT_LINE = /^(?:作词|作曲|编曲|制作人?|词|曲|混音|录音|录音师|吉他|贝斯|鼓|和声|合声|合音|演唱|监制|出品人?|发行|母带|统筹|弦乐|钢琴|策划|OP|SP|Producer|Composer|Lyricist|Arranger|Mixing|Mastering)\s*[:：]/i

/** A line that survived cleanup, with its text weight already measured. */
export interface Prepared {
  start: number
  text: string
  translation: string | null
  romanization: string | null
  script: LyricScript
  weight: number
  singable: boolean
  /**
   * The line's own end, when the platform declared one.
   *
   * A worded line's sheet gives both a line span and per-word spans; the span is
   * kept because the tail of it — after the last word — is a held note, and
   * dropping it would pull the next line's `until` forward.
   */
  end: number | null
  /**
   * Word timings the platform shipped, already cleaned.
   *
   * Empty is the ordinary LRC case and switches the whole plan for this line
   * over to estimation. Non-empty means nothing about this line is guessed.
   */
  words: LyricSourceWord[]
}

/**
 * Cleans a provider sheet into ordered, deduplicated, singable-or-not lines.
 *
 * Sorting is not defensive programming: providers merge original and
 * translation tracks by timestamp, and a translation-only line can arrive with
 * the same time as its original. Same-time duplicates keep the first (the one
 * that actually has words) so a line is never revealed twice.
 */
export function prepare(lines: readonly LyricSourceLine[]): Prepared[] {
  const ordered = lines
    .filter(line => Number.isFinite(line.time) && line.time >= 0)
    .slice()
    .sort((left, right) => left.time - right.time)

  const prepared: Prepared[] = []
  for (const line of ordered) {
    const text = line.text.trim()
    const translation = line.translation?.trim() || null
    const romanization = line.romanization?.trim() || null
    if (!text && !translation && !romanization)
      continue
    if (text && CREDIT_LINE.test(text))
      continue

    const previous = prepared.at(-1)
    if (previous && Math.abs(previous.start - line.time) < 0.001) {
      previous.translation ??= translation
      previous.romanization ??= romanization
      // A duplicate can be the richer of the two — the provider sometimes ships
      // the same line twice, once with word timings and once without.
      if (previous.words.length === 0 && line.words && line.words.length > 0)
        previous.words = cleanWords(line.words, line.time)
      continue
    }

    const weight = weighLyric(text)
    const words = line.words ? cleanWords(line.words, line.time) : []
    prepared.push({
      start: line.time,
      text,
      translation,
      romanization,
      script: weight.script,
      weight: weight.weight,
      singable: weight.syllables > 0,
      end: finiteOrNull(line.end),
      words,
    })
  }
  return prepared
}

/**
 * Drops the timings that cannot be drawn and clamps the rest to the track.
 *
 * A word before its own line, or after the sheet's end, is a rounding artefact
 * of the platform's encoder rather than something to render. Keeping the order
 * monotonic is what stops the fill from sweeping backwards mid-line, which reads
 * as a glitch on every repetition.
 */
function cleanWords(words: readonly LyricSourceWord[], lineStart: number): LyricSourceWord[] {
  const out: LyricSourceWord[] = []
  let floor = lineStart
  for (const word of words) {
    const text = word.text.trim()
    if (!text || !Number.isFinite(word.start) || !Number.isFinite(word.end))
      continue
    const start = Math.max(floor, word.start)
    const end = Math.max(start, word.end)
    out.push({ text: word.text, start, end })
    floor = start
  }
  return out
}

/**
 * The time each line has before the next one starts.
 *
 * The last line is open unless the caller knows the track length, which is
 * exactly when `until` on the final frame can be answered honestly.
 */
export function slotsOf(
  prepared: readonly Prepared[],
  duration: number | null,
): Array<number | null> {
  return prepared.map((line, index) => {
    const next = prepared[index + 1]
    if (next)
      return next.start - line.start
    return duration !== null ? duration - line.start : null
  })
}
