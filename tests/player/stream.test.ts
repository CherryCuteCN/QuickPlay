/**
 * Stream attachment.
 *
 * Pins the shape providers actually hand out: one progressive file per level,
 * opened straight on the element. Nothing here segments bytes or follows a
 * manifest, so a regression that reintroduces a Media Source path would have to
 * change this contract on purpose.
 */

import { describe, expect, it } from 'vitest'
import { normalizeMediaUrl, openStream } from '../../packages/player/src/engine/stream'
import type { AudioElementLike } from '../../packages/player/src/platform/audio'

class FakeAudio implements AudioElementLike {
  src = ''
  volume = 1
  muted = false
  currentTime = 0
  duration = 0
  preload = ''
  loadCalls = 0
  pauseCalls = 0

  async play(): Promise<void> {}
  pause(): void {
    this.pauseCalls += 1
  }

  load(): void {
    this.loadCalls += 1
  }

  addEventListener(): void {}
  removeEventListener(): void {}
}

describe('normalizeMediaUrl', () => {
  it('upgrades http to https', () => {
    expect(normalizeMediaUrl('http://ws.stream.qqmusic.qq.com/M500.mp3'))
      .toBe('https://ws.stream.qqmusic.qq.com/M500.mp3')
  })

  it('resolves protocol-relative urls to https', () => {
    expect(normalizeMediaUrl('//isure.stream.qqmusic.qq.com/a.flac'))
      .toBe('https://isure.stream.qqmusic.qq.com/a.flac')
  })

  it('leaves an https url alone and trims whitespace', () => {
    expect(normalizeMediaUrl('  https://a.tc.qq.com/x.m4a  '))
      .toBe('https://a.tc.qq.com/x.m4a')
  })

  it('does not rewrite a host that merely contains http', () => {
    expect(normalizeMediaUrl('https://http.cdn.qq.com/a.mp3'))
      .toBe('https://http.cdn.qq.com/a.mp3')
  })
})

describe('openStream', () => {
  it('assigns the url and starts loading', () => {
    const audio = new FakeAudio()
    const handle = openStream(audio, 'http://ws.stream.qqmusic.qq.com/M500.mp3')

    expect(handle.url).toBe('https://ws.stream.qqmusic.qq.com/M500.mp3')
    expect(audio.src).toBe('https://ws.stream.qqmusic.qq.com/M500.mp3')
    expect(audio.loadCalls).toBe(1)
  })

  it('uses the element source rather than a blob handle', () => {
    const audio = new FakeAudio()
    openStream(audio, 'https://a.tc.qq.com/x.flac')

    // A Media Source path would hand the element a `blob:` url and own a
    // SourceBuffer; progressive playback never does.
    expect(audio.src.startsWith('blob:')).toBe(false)
  })

  it('tears the element down on destroy', () => {
    const audio = new FakeAudio()
    const handle = openStream(audio, 'https://a.tc.qq.com/x.mp3')
    handle.destroy()

    expect(audio.pauseCalls).toBe(1)
    expect(audio.src).toBe('')
  })
})
