/**
 * The payload guard for the player capsule.
 *
 * The capsule renders whatever another window sends over IPC, so this check is
 * the trust boundary: a malformed song must be dropped before it reaches the
 * renderer, and a valid one must survive untouched (including the nulls a
 * provider legitimately reports).
 */

import { describe, expect, it } from 'vitest'
import { isPlayPayload, type PlayPayload } from '../../shared/player'

function song(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    provider: 'qqmusic',
    id: '0039MnYb0qxYhV',
    name: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    duration: 269,
    artwork: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000001.jpg',
    ...overrides,
  }
}

describe('isPlayPayload', () => {
  it('accepts a complete song', () => {
    expect(isPlayPayload(song())).toBe(true)
  })

  it('accepts the unknowns a provider may report', () => {
    expect(isPlayPayload(song({ duration: null, artwork: null }))).toBe(true)
  })

  it('rejects non-objects', () => {
    for (const value of [null, undefined, 'song', 42, []])
      expect(isPlayPayload(value)).toBe(false)
  })

  it('rejects a missing or unsafe id', () => {
    for (const id of ['', 'abc/../def', '中文', 7, null])
      expect(isPlayPayload(song({ id }))).toBe(false)
  })

  it('rejects a blank title', () => {
    for (const name of ['', '   ', 5, null])
      expect(isPlayPayload(song({ name }))).toBe(false)
  })

  it('rejects an unknown provider', () => {
    for (const provider of ['', 1, null, 'x'.repeat(64)])
      expect(isPlayPayload(song({ provider }))).toBe(false)
  })

  it('rejects non-finite durations', () => {
    for (const duration of [Number.NaN, Number.POSITIVE_INFINITY, -1, '269'])
      expect(isPlayPayload(song({ duration }))).toBe(false)
  })

  it('rejects text fields of the wrong type', () => {
    expect(isPlayPayload(song({ artist: null }))).toBe(false)
    expect(isPlayPayload(song({ album: 3 }))).toBe(false)
    expect(isPlayPayload(song({ artwork: 3 }))).toBe(false)
  })

  it('narrows the value it accepted', () => {
    const value: unknown = song()
    expect(isPlayPayload(value)).toBe(true)
    // Only compiles once the guard has narrowed the type.
    const payload = value as PlayPayload
    expect(payload.name).toBe('晴天')
  })
})
