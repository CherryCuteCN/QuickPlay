/**
 * The clock guard for the lyrics overlay.
 *
 * The overlay paints whatever the capsule sends over IPC, so a malformed sample
 * has to be dropped before it can seek the line, and a valid one has to survive
 * untouched — including a paused song and a duration the player does not know yet.
 */

import { describe, expect, it } from 'vitest'
import {
  clampLyricFont,
  isLyricClock,
  isLyricWindowState,
  LYRIC_FONT_DEFAULT,
  LYRIC_FONT_MAX,
  LYRIC_FONT_MIN,
} from '../../shared/lyrics'

function clock(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    provider: 'qqmusic',
    id: '0039MnYb0qxYhV',
    name: '晴天',
    position: 12.5,
    duration: 269,
    playing: true,
    at: 1_700_000_000_000,
    ...overrides,
  }
}

describe('isLyricClock', () => {
  it('accepts a sample the overlay can interpolate', () => {
    expect(isLyricClock(clock())).toBe(true)
  })

  it('accepts a paused song whose length is still unknown', () => {
    expect(isLyricClock(clock({ playing: false, duration: 0, position: 0 }))).toBe(true)
  })

  it('rejects a sample that cannot be trusted', () => {
    expect(isLyricClock(null)).toBe(false)
    expect(isLyricClock(clock({ playing: 'yes' }))).toBe(false)
    expect(isLyricClock(clock({ position: -1 }))).toBe(false)
    expect(isLyricClock(clock({ name: '   ' }))).toBe(false)
    expect(isLyricClock(clock({ id: '../nope' }))).toBe(false)
    expect(isLyricClock(clock({ at: Number.NaN }))).toBe(false)
  })
})

describe('clampLyricFont', () => {
  it('snaps to the step and stays inside the range', () => {
    expect(clampLyricFont(33)).toBe(34)
    expect(clampLyricFont(19)).toBe(20)
    expect(clampLyricFont(1)).toBe(LYRIC_FONT_MIN)
    expect(clampLyricFont(400)).toBe(LYRIC_FONT_MAX)
    expect(clampLyricFont(Number.NaN)).toBe(LYRIC_FONT_DEFAULT)
  })
})

describe('isLyricWindowState', () => {
  it('accepts the broadcast the capsule paints its button from', () => {
    expect(isLyricWindowState({ open: true, locked: false, fontSize: 34 })).toBe(true)
    expect(isLyricWindowState({ open: true, locked: false })).toBe(false)
  })
})
