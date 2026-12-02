/**
 * What the tray menu is allowed to repaint for.
 *
 * The renderer publishes a snapshot four times a second while a song plays, and
 * every one of those reaches the main process. The menu only ever shows two of
 * the fields, so everything else — the playhead above all — has to be filtered
 * out before it can touch a native menu. Rebuilding or repainting a menu that
 * often would make it unusable while open.
 */

import { describe, expect, it } from 'vitest'
import type { MediaState, MediaTrackState } from '../../electron/modules/media/contract'
import { EMPTY_TRANSPORT, sameTransport, transportFrom } from '../../electron/modules/media/transport'

const track: MediaTrackState = {
  id: '0039MnYb0qxYhV',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  artwork: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000001.jpg',
  durationMs: 269_000,
}

function state(overrides: Partial<MediaState> = {}): MediaState {
  return {
    status: 'playing',
    positionMs: 0,
    volume: 0.6,
    muted: false,
    mode: 'order',
    shuffle: false,
    repeat: 'off',
    canNext: false,
    canPrevious: false,
    track,
    ...overrides,
  }
}

describe('transport slice', () => {
  it('carries the status, the title, and the play mode', () => {
    expect(transportFrom(state({ status: 'paused' })))
      .toEqual({ status: 'paused', title: '晴天', mode: 'order' })
  })

  it('reports no title before anything has played', () => {
    expect(transportFrom(state({ track: null, status: 'stopped' }))).toEqual(EMPTY_TRANSPORT)
  })

  it('ignores the playhead, position, and level', () => {
    const first = transportFrom(state({ positionMs: 0 }))
    const later = transportFrom(state({ positionMs: 61_500, volume: 0.1, muted: true }))

    expect(sameTransport(first, later)).toBe(true)
  })

  it('sees a status change', () => {
    expect(sameTransport(transportFrom(state()), transportFrom(state({ status: 'paused' })))).toBe(false)
  })

  it('sees a track change', () => {
    const next = state({ track: { ...track, id: 'other', title: '稻香' } })

    expect(sameTransport(transportFrom(state()), transportFrom(next))).toBe(false)
  })

  it('sees a track being cleared', () => {
    expect(sameTransport(transportFrom(state()), transportFrom(state({ track: null })))).toBe(false)
  })

  it('sees a play-mode change', () => {
    // The mode row is both a readout and a button, so its label has to follow a
    // change the listener just made from the capsule.
    expect(sameTransport(transportFrom(state()), transportFrom(state({ mode: 'shuffle' })))).toBe(false)
  })
})
