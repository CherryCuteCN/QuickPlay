/**
 * Turning provider timestamps into an animation plan.
 *
 * Every provider ships line-level LRC: one number saying when each line
 * *starts*, and nothing saying when it ends, how fast it is sung, or how long
 * the band holds the last note. Apple Music's lyric view looks effortless
 * because it never guesses any of those from the clock — it derives them from
 * the words and from the shape of the whole sheet.
 *
 * This module does the same, in three passes:
 *
 * 1. **Per line**, weigh the text (`weighLyric`): syllables sung, plus the
 *    breaths its punctuation asks for. "晚安" is two beats, "Goodnight" is two,
 *    "Goodnight……" is nearly three — which a character count gets wrong every
 *    time, and why Chinese and English lines drift apart when the same seconds
 *    are divided by character count.
 * 2. **Across the song**, measure the delivery rate from the timestamps
 *    themselves (`measurePace`). Each line's slot divided by its weight
 *    estimates seconds-per-beat, but a slot is an upper bound — it holds the
 *    words *and* however long the band held the note — so the estimate is taken
 *    from the tightest lines, which had no room to hold anything. A chorus is
 *    then allowed to run slightly ahead of its verse neighbours.
 * 3. **Per line again**, compare what the words need against the time actually
 *    available (`frameOf`). If they fit, the words finish and the remainder is
 *    `hold`: the animated pause where nothing moves and the finished line simply
 *    breathes. If they do not fit (a rapid line, or a timestamp the platform
 *    rounded tight), the reveal compresses to the slot rather than overlapping
 *    the next line.
 *
 * The output is descriptive, not prescriptive: it says when each token lights
 * up and how long the pause after it lasts, and leaves the actual scaling,
 * fading, and scrolling to the renderer.
 */

import type { LyricSourceLine, LyricTimeline } from './model'
import type { LyricTimingOptions } from './model'
import { frameOf } from './frame'
import { ASSUMED_BEAT, forced, measurePace } from './pace'
import { resolveTiming } from './options'
import { createPlayhead, idle } from './playhead'
import { prepare, slotsOf } from './prepare'

/**
 * Plans a whole lyric sheet: line windows, per-token reveal, and every pause.
 *
 * The result is deterministic and dependency-free — same input, same plan — so
 * it can be computed in a worker, cached by track id, or asserted in a test.
 */
export function timelineFromLyrics(
  lines: readonly LyricSourceLine[],
  options: LyricTimingOptions = {},
): LyricTimeline {
  const timing = resolveTiming(options)
  const prepared = prepare(lines)
  if (prepared.length === 0) {
    return {
      rate: 1 / ASSUMED_BEAT,
      frames: [],
      lead: 0,
      frameAt: () => -1,
      stateAt: () => idle(),
    }
  }

  const slots = slotsOf(prepared, timing.duration)
  const tempo = timing.rate !== null
    ? forced(timing.rate, prepared.length)
    : measurePace(prepared, slots, timing.localWindow)

  const frames = prepared.map((line, index) => frameOf(line, index, {
    slot: slots[index] ?? null,
    pace: tempo.paces[index]!,
    timing,
  }))

  // The song's delivery rate: the measured tempo, or the caller's own when one
  // was forced. Never the mean of the per-line paces — those are blended toward
  // local neighbourhoods, so their average describes the blend rather than the
  // song.
  const rate = timing.rate ?? 1 / tempo.beat
  const playhead = createPlayhead(frames)

  return {
    rate,
    frames,
    lead: frames[0]!.start,
    frameAt: playhead.frameAt,
    stateAt: playhead.stateAt,
  }
}
