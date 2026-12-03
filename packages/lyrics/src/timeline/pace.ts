/**
 * Measuring how fast this song is delivered, and how much each line may drift
 * from that rate.
 *
 * This is the step that separates a sung reveal from a karaoke wipe, and it
 * rests on one judgement: a line's slot is an *upper bound* on its delivery,
 * not the delivery itself.
 */

import type { Prepared } from './prepare'
import { clamp, quantile } from './numbers'

/**
 * A slot longer than this is treated as an instrumental break rather than as
 * evidence of a slow line, so one solo does not drag the whole song's tempo.
 */
const BREAK_SLOT = 16

/** Bounds on the measured rate, in seconds per beat. */
const SLOWEST_BEAT = 0.62
const QUICKEST_BEAT = 0.12

/** Fallback when a sheet has no usable pair to measure: ~4.5 syllables/second. */
export const ASSUMED_BEAT = 0.22

/**
 * The measured tempo plus the per-line paces derived from it.
 *
 * `beat` is the tempo itself in seconds per beat, kept alongside the paces
 * because the paces are blended toward local neighbourhoods and so are not a
 * faithful report of the song's delivery. A caller asking "how fast is this
 * song?" wants `beat`, not the mean of the blends.
 */
export interface Tempo {
  beat: number
  paces: number[]
}

/**
 * Seconds per beat for each line, measured from the spaces between the lines.
 *
 * The key decision is that a line's slot is an *upper bound* on its delivery,
 * not the delivery itself: a slot contains the words plus however long the band
 * held the last note. Dividing a whole slot by its weight therefore reports the
 * tempo of a song where nobody ever pauses — and then every planned line fills
 * its slot exactly, `hold` collapses to zero everywhere, and the view has no
 * pauses to animate. That is the failure this function exists to avoid.
 *
 * So the tempo is measured from the *tightest* lines, the ones with the least
 * room to spare. A low quantile of slot-per-beat is the line that had to be
 * sung at full speed, which is the best available estimate of how fast this
 * singer actually delivers. Breaks never enter the sample at all (their slots
 * are too long to be a line's), and a slower line's leftover time then
 * correctly becomes its hold.
 *
 * Finally each line is pulled toward its own neighbourhood, because a chorus is
 * genuinely faster than the verse before it and one song-wide number would make
 * the reveal lag through it.
 */
export function measurePace(
  prepared: readonly Prepared[],
  slots: readonly (number | null)[],
  localWindow: number,
): Tempo {
  const samples: Array<number | null> = prepared.map((line, index) => {
    if (!line.singable || line.weight <= 0)
      return null
    // A timed line measures the tempo itself: the sheet says exactly when the
    // words start and stop, so the ratio is delivery with no hold folded in.
    // This is a strictly better sample than the slot arithmetic below, which is
    // why the estimated path gets more accurate the more of a sheet is timed.
    if (line.words.length > 0)
      return (line.words.at(-1)!.end - line.start) / line.weight
    const slot = slots[index]
    if (slot === undefined || slot === null || slot <= 0 || slot > BREAK_SLOT)
      return null
    return slot / line.weight
  })

  const usable = samples.filter((sample): sample is number => sample !== null)
  if (usable.length === 0)
    return settled(clamp(ASSUMED_BEAT, QUICKEST_BEAT, SLOWEST_BEAT), prepared.length)

  // The tightest fifth of lines is the floor: the singer had no room to hold
  // anything there, so that ratio *is* the delivery rate rather than a mix of
  // delivery and a held note. A quantile rather than a minimum, because one
  // timestamp the platform rounded a hair tight would otherwise set the tempo
  // for the whole song.
  const beat = clamp(quantile(usable, 0.2), QUICKEST_BEAT, SLOWEST_BEAT)

  const paces = prepared.map((_, index) => {
    const nearby: number[] = []
    const window = Math.max(0, localWindow)
    for (let offset = -window; offset <= window; offset += 1) {
      const cursor = index + offset
      if (cursor < 0 || cursor >= samples.length)
        continue
      const sample = samples[cursor]!
      if (sample !== null)
        nearby.push(sample)
    }
    // The neighbourhood speaks through its own tightest lines, for the same
    // reason the global estimate does — a run of held notes would otherwise
    // report a tempo nobody is singing at. Capped just above the floor too: a
    // squeezed line is the one thing the floor already corrected for.
    const local = nearby.length >= 3
      ? clamp(quantile(nearby, 0.25), QUICKEST_BEAT, SLOWEST_BEAT)
      : beat
    const blended = beat * 0.6 + Math.min(local, beat * 1.25) * 0.4
    return clamp(blended, QUICKEST_BEAT, SLOWEST_BEAT)
  })

  return { beat, paces }
}

/** One tempo for the whole song, for a sheet with nothing to measure. */
export function settled(beat: number, lines: number): Tempo {
  return { beat, paces: Array.from({ length: lines }, () => beat) }
}

/**
 * One tempo for the whole song, from a rate the caller forced.
 *
 * The paces are bounded like any measured one so a caller previewing an absurd
 * rate cannot make a reveal instantaneous; `beat` itself is left as given,
 * because a forced rate is reported back to the caller verbatim.
 */
export function forced(rate: number, lines: number): Tempo {
  const pace = clamp(1 / rate, QUICKEST_BEAT, SLOWEST_BEAT)
  return { beat: 1 / rate, paces: Array.from({ length: lines }, () => pace) }
}
