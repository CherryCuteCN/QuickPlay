/**
 * Planning one line: how long its reveal takes, and what happens after it.
 *
 * The single judgement this file encodes is *which bound the reveal obeys*.
 * A timed line is replayed from the platform's own windows; an estimated line
 * takes what its words need at this line's pace, bounded below by legibility
 * and above by the time actually available, so a rapid line compresses rather
 * than overlapping its neighbour.
 */

import { tokenizeLyric } from '../script'
import type { LyricFrame } from './model'
import type { Timing } from './options'
import type { Prepared } from './prepare'
import { alignWords, reveal } from './reveal'

/** Everything a single line's plan needs that is not the line itself. */
export interface FrameContext {
  /** Seconds available before the next line, or null when the last line is open. */
  slot: number | null
  /** Seconds per beat for this line, from the song's tempo or the caller's rate. */
  pace: number
  timing: Timing
}

/** Plans one cleaned line into its frame. */
export function frameOf(line: Prepared, index: number, context: FrameContext): LyricFrame {
  const { slot, pace, timing } = context
  const tokens = line.singable ? tokenizeLyric(line.text) : []
  const until = slot === null ? null : line.start + slot

  // A timed line is replayed, not planned: the sheet already says when every
  // word lands and stops, so the line's end is its last word's end and there is
  // nothing left to estimate. This is the branch a word-timed sheet exists for,
  // and it is checked first so no amount of tempo reasoning can override a
  // performance the platform actually measured.
  const timed = line.words.length > 0 ? alignWords(tokens, line.words, line.start) : []
  const start = timed.length > 0 ? timed[0]!.at : line.start
  const span = timed.length > 0
    ? timed.at(-1)!.until - start
    : estimatedSpan(line, start, until, pace, timing)

  const end = start + span
  const hold = Math.max(0, (until ?? end) - end)
  const rest = hold >= timing.restAt

  return {
    index,
    start: line.start,
    end,
    until: until ?? end,
    hold,
    rest,
    // Only a real break clears the line. A two second pause is a held note or a
    // breath, and the finished line should stay lit through it — Apple Music
    // shows its pulsing indicator in instrumental sections, not after every
    // phrase. A short pause therefore keeps the line until the next one starts,
    // and the renderer has nothing to branch on.
    //
    // An interlude is the indicator state by definition: there is no line to
    // hold, so it starts as dots rather than displaying a blank line first.
    dotsAt: !line.singable
      ? line.start
      : rest
        ? end + timing.lingering
        : (until ?? end),
    kind: line.singable ? 'line' : 'interlude',
    text: line.text,
    translation: line.translation,
    romanization: line.romanization,
    script: line.script,
    tokens: timed.length > 0 ? timed : reveal(tokens, line.start, span),
  }
}

/**
 * What the words need at this line's pace, bounded by both ends: never shorter
 * than a legible reveal, never longer than the slot it has.
 *
 * A sheet that timed the line without timing its words still says where the
 * line stops, and that is a tighter bound than the next line's start — the
 * difference between the two is the instrumental gap.
 */
function estimatedSpan(
  line: Prepared,
  start: number,
  until: number | null,
  pace: number,
  timing: Timing,
): number {
  const wanted = Math.max(line.weight * pace, line.singable ? timing.minLine : 0)
  const ceiling = line.end !== null && line.end > line.start
    ? Math.min(line.end, until ?? Number.POSITIVE_INFINITY)
    : until
  return ceiling === null ? wanted : Math.min(wanted, Math.max(ceiling - start, 0))
}
