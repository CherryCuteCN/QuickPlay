/**
 * Pairing a translation track with the lines it translates.
 *
 * Every platform ships a second language as its own timed body rather than as a
 * field on each line, so a gloss is a *join* between two independently
 * timestamped tracks — and the join is the only part of lyric handling that
 * needs care, because the two are rounded to different precisions and either
 * one may skip lines the other has.
 *
 * The two failure modes are not symmetric. A missing gloss is a line the
 * listener reads in one language. A gloss paired one line off shifts *every*
 * remaining line, which is unreadable — so the tolerance is tight and each
 * translation is consumed exactly once.
 */

/** One translation line, with the timestamp it will be paired on. */
export interface GlossLine {
  /** Start, in seconds. */
  time: number
  text: string
}

/**
 * How far apart two tracks may be and still describe the same line, in seconds.
 *
 * Both bodies are stamped from the same performance, so a correct pair is
 * usually within a few milliseconds; this is the centisecond rounding the two
 * tracks do independently, not a guess. It stays tight on purpose.
 */
const PAIR_TOLERANCE = 0.15

/**
 * Pairs translations with the lines they translate, in order.
 *
 * The cursor only moves forward, so a sheet whose tracks are both in order pairs
 * in one pass. Each line takes the nearest unconsumed translation within the
 * tolerance; anything further away means the platform had nothing for that line,
 * and the cursor stays put for the next one.
 *
 * `startOf` is passed in rather than assumed because formats name the field
 * differently and a shared accessor is cheaper than reshaping a whole sheet.
 */
export function pairTranslations<T>(
  lines: readonly T[],
  glosses: readonly GlossLine[],
  startOf: (line: T) => number,
): Array<string | null> {
  const paired: Array<string | null> = []
  let cursor = 0
  for (const line of lines) {
    const time = startOf(line)
    while (cursor < glosses.length && glosses[cursor]!.time < time - PAIR_TOLERANCE)
      cursor += 1

    const candidate = glosses[cursor]
    if (candidate && Math.abs(candidate.time - time) <= PAIR_TOLERANCE) {
      paired.push(candidate.text)
      cursor += 1
      continue
    }
    paired.push(null)
  }
  return paired
}

/**
 * Whether a translated line has anything to show.
 *
 * Platforms write a placeholder into a slot that has no translation — QQ uses
 * `//` — and an empty or placeholder line is not a gloss: pairing it would
 * replace a readable line with nothing.
 */
export function usableGloss(text: string | null | undefined): string | null {
  const trimmed = text?.trim() ?? ''
  if (!trimmed || trimmed === '//')
    return null
  return trimmed
}
