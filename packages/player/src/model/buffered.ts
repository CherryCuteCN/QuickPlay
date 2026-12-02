/**
 * What has been downloaded, as plain numbers.
 *
 * The engine reads the element's `TimeRanges` and publishes plain ranges, so
 * every surface (a progress bar, the lyrics clock, a test) works with the same
 * shape and nothing else touches a DOM object. Kept here rather than in the
 * engine because these are pure conversions with their own edge cases:
 * `TimeRanges` throws on an out-of-range index and reports empty ranges at 0/0
 * before the first byte lands.
 */

import type { TimeRangesLike } from '../platform/audio'
import type { BufferedRange } from './state'

/** Ranges shorter than this are treated as noise and dropped. */
const MIN_RANGE_SECONDS = 0.05

/**
 * Reads `TimeRanges` into plain, sorted, non-overlapping ranges.
 *
 * The element is not required to hand out a tidy list: a seek can leave the
 * old stretch and the new one behind, adjacent ranges can touch, and an
 * unloaded element reports a single `0..0`. All of that is normalised here so a
 * progress bar can paint segments without defending itself.
 */
export function readBuffered(ranges: TimeRangesLike | null | undefined): BufferedRange[] {
  if (!ranges || typeof ranges.length !== 'number')
    return []

  const sorted: BufferedRange[] = []
  for (let index = 0; index < ranges.length; index += 1) {
    let start: number
    let end: number
    try {
      start = ranges.start(index)
      end = ranges.end(index)
    }
    catch {
      // An index that vanished between reading `length` and `start()`.
      continue
    }
    if (!Number.isFinite(start) || !Number.isFinite(end))
      continue
    if (end - start < MIN_RANGE_SECONDS)
      continue
    sorted.push({ start: Math.max(start, 0), end })
  }

  sorted.sort((left, right) => left.start - right.start)

  const merged: BufferedRange[] = []
  for (const range of sorted) {
    const last = merged[merged.length - 1]
    // Touching or overlapping stretches are one stretch: two segments drawn
    // side by side would leave a hairline of unplayed track between them.
    if (last && range.start <= last.end + 0.05)
      last.end = Math.max(last.end, range.end)
    else
      merged.push({ ...range })
  }
  return merged
}

/** Whether two range lists describe the same downloaded state, within a tick. */
export function sameBuffered(left: readonly BufferedRange[], right: readonly BufferedRange[]): boolean {
  if (left.length !== right.length)
    return false
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]!
    const b = right[index]!
    if (Math.abs(a.start - b.start) > 0.05 || Math.abs(a.end - b.end) > 0.05)
      return false
  }
  return true
}

/**
 * How far ahead of `position` playback can keep going without a stall.
 *
 * Zero when the playhead sits in a gap (right after a seek into unbuffered
 * track), which is exactly the moment a "buffering" indicator is honest.
 */
export function bufferedAhead(ranges: readonly BufferedRange[], position: number): number {
  for (const range of ranges) {
    if (position >= range.start - 0.05 && position <= range.end)
      return Math.max(range.end - position, 0)
  }
  return 0
}

/** Whether `position` sits inside a downloaded stretch. */
export function isBufferedAt(ranges: readonly BufferedRange[], position: number): boolean {
  return ranges.some(range => position >= range.start - 0.05 && position <= range.end)
}
