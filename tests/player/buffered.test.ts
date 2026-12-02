/**
 * Buffered-range reading.
 *
 * The element's `TimeRanges` is the only source of truth for "how much is
 * downloaded", and it is a shape that throws on a stale index and reports a
 * single `0..0` before the first byte lands. Everything a progress bar needs to
 * trust is pinned here.
 */

import { describe, expect, it } from 'vitest'
import { bufferedAhead, isBufferedAt, readBuffered, sameBuffered } from '../../packages/player/src/model/buffered'
import type { TimeRangesLike } from '../../packages/player/src/platform/audio'

function ranges(...pairs: Array<[number, number]>): TimeRangesLike {
  return {
    length: pairs.length,
    start: index => pairs[index]![0],
    end: index => pairs[index]![1],
  }
}

describe('readBuffered', () => {
  it('reads a single range', () => {
    expect(readBuffered(ranges([0, 30]))).toEqual([{ start: 0, end: 30 }])
  })

  it('treats a missing or empty source as nothing downloaded', () => {
    expect(readBuffered(null)).toEqual([])
    expect(readBuffered(undefined)).toEqual([])
    expect(readBuffered(ranges())).toEqual([])
  })

  it('drops the 0..0 an element reports before loading', () => {
    // A visible zero-width segment would be a dot at the far left of the bar.
    expect(readBuffered(ranges([0, 0]))).toEqual([])
  })

  it('sorts ranges a seek left out of order', () => {
    // Seeking forward leaves the old stretch behind the new one.
    expect(readBuffered(ranges([120, 150], [0, 20]))).toEqual([
      { start: 0, end: 20 },
      { start: 120, end: 150 },
    ])
  })

  it('merges touching ranges into one stretch', () => {
    expect(readBuffered(ranges([0, 20], [20, 40]))).toEqual([{ start: 0, end: 40 }])
  })

  it('keeps a real hole between two stretches', () => {
    // The hole is the point: it is what the bar must draw as un-downloaded.
    expect(readBuffered(ranges([0, 20], [60, 90]))).toEqual([
      { start: 0, end: 20 },
      { start: 60, end: 90 },
    ])
  })

  it('clamps a negative start and ignores non-finite values', () => {
    expect(readBuffered(ranges([-5, 10]))).toEqual([{ start: 0, end: 10 }])
    expect(readBuffered(ranges([Number.NaN, 10]))).toEqual([])
  })

  it('skips an index that throws instead of failing the whole read', () => {
    const flaky: TimeRangesLike = {
      length: 2,
      start: (index) => {
        if (index === 0)
          throw new Error('gone')
        return 10
      },
      end: () => 20,
    }
    expect(readBuffered(flaky)).toEqual([{ start: 10, end: 20 }])
  })
})

describe('sameBuffered', () => {
  it('treats sub-tick movement as unchanged', () => {
    // `progress` fires several times a second; a bar must not repaint for a
    // range that grew by a hundredth of a second.
    expect(sameBuffered([{ start: 0, end: 30 }], [{ start: 0, end: 30.01 }])).toBe(true)
  })

  it('notices a real change', () => {
    expect(sameBuffered([{ start: 0, end: 30 }], [{ start: 0, end: 31 }])).toBe(false)
    expect(sameBuffered([{ start: 0, end: 30 }], [{ start: 0, end: 30 }, { start: 60, end: 70 }])).toBe(false)
  })
})

describe('bufferedAhead', () => {
  it('measures the runway behind the playhead', () => {
    expect(bufferedAhead([{ start: 0, end: 30 }], 10)).toBe(20)
  })

  it('reports zero when the playhead sits in a hole', () => {
    // Exactly the moment a "buffering" indicator is honest.
    expect(bufferedAhead([{ start: 0, end: 20 }, { start: 60, end: 90 }], 30)).toBe(0)
  })

  it('reports zero once download has not caught up at all', () => {
    expect(bufferedAhead([], 10)).toBe(0)
  })
})

describe('isBufferedAt', () => {
  it('knows both inside and outside a stretch', () => {
    const list = [{ start: 0, end: 20 }, { start: 60, end: 90 }]
    expect(isBufferedAt(list, 5)).toBe(true)
    expect(isBufferedAt(list, 30)).toBe(false)
    expect(isBufferedAt(list, 75)).toBe(true)
  })
})
