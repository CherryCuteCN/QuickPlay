/**
 * The hook-point priority chain.
 *
 * Both entry points into the provider — the client used by the desktop bridge
 * and the catalog source — must answer "where does the chorus start" the same
 * way, so the ranking lives here and is exercised once. Getting the order wrong
 * is the failure that matters: a lyric guess that disagrees with the platform's
 * own position would move the marker off the chorus on the majority of tracks.
 */

import { describe, expect, it } from 'vitest'
import { hookOf } from '../../../packages/providers/src/qqmusic/api/highlight'
import { normalizeSong } from '../../../packages/providers/src/qqmusic/api/normalize'
import type { QQMusicLyric } from '../../../packages/providers/src/qqmusic/types'

/** A song payload shaped like the real one, carrying only what the tests read. */
function song(file: Record<string, unknown> = {}) {
  return normalizeSong({ mid: 'song1', name: '晴天', interval: 269, file })
}

/** A lyric body with the same shape the API returns after alignment. */
function lyric(...lines: Array<[number, string]>): QQMusicLyric {
  return {
    lyricBase64: null,
    translationBase64: null,
    lyric: null,
    translation: null,
    wordTimed: false,
    lines: lines.map(([time, text]) => ({
      time,
      text,
      translation: null,
      end: null,
      words: [],
    })),
  }
}

describe('normalizeHook', () => {
  it('reads the platform position in seconds', () => {
    // Only the start survives: `try_end` is where the preview stops, which is a
    // different question from where the chorus starts.
    expect(song({ try_begin: 84_346, try_end: 142_843 })?.hookAt).toBeCloseTo(84.35, 2)
  })

  it('reports no position for a catalogue entry with no interval', () => {
    // Zero is what an unplayable entry reports; treating it as a position would
    // put the marker at 0:00 on every one of them.
    expect(song({ try_begin: 0, try_end: 0 })?.hookAt).toBeNull()
  })

  it('reports no position when the payload omits the field', () => {
    expect(song({ size_flac: 55_397_039 })?.hookAt).toBeNull()
  })

  it('keeps the position even when only the start is present', () => {
    // A marker needs one number, so a payload that declares no end is still usable.
    expect(song({ try_begin: 60_000 })?.hookAt).toBeCloseTo(60, 2)
  })
})

describe('hookOf', () => {
  it('prefers the platform position over the lyric guess', () => {
    const found = hookOf(
      song({ try_begin: 84_346, try_end: 142_843 }),
      lyric(
        [40, '故事的小黄花'],
        [84.9, '刮风这天我试过握着你手'],
        [90.4, '但偏偏雨渐渐大到我看你不见'],
        [182.9, '刮风这天我试过握着你手'],
        [188.4, '但偏偏雨渐渐大到我看你不见'],
      ),
    )

    expect(found?.source).toBe('platform')
    expect(found?.at).toBeCloseTo(84.35, 2)
  })

  it('falls back to the lyrics when the payload declares no position', () => {
    const found = hookOf(
      song({}),
      lyric(
        [42, '主歌一句'],
        [50, '主歌二句'],
        [70, '副歌一句'],
        [78, '副歌二句'],
        [120, '副歌一句'],
        [128, '副歌二句'],
      ),
    )

    expect(found?.source).toBe('lyric')
    expect(found?.at).toBeCloseTo(70, 1)
  })

  it('answers null when there is neither a position nor a lyric', () => {
    expect(hookOf(song({}), null)).toBeNull()
    expect(hookOf(null, null)).toBeNull()
  })
})
