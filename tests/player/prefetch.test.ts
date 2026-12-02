/**
 * Background warm-up of the next track.
 *
 * The prefetcher owns a throwaway element that only exists to pull bytes into
 * the media cache, so the contract worth pinning is: it never plays, it never
 * makes sound, it replaces rather than stacks, and it lets go of everything on
 * clear.
 */

import { describe, expect, it, vi } from 'vitest'
import { createPrefetcher } from '../../packages/player/src/engine/prefetch'
import type { AudioElementLike } from '../../packages/player/src/platform/audio'

class WarmAudio implements AudioElementLike {
  src = ''
  volume = 1
  muted = false
  currentTime = 0
  duration = 0
  preload = ''
  loadCalls = 0
  pauseCalls = 0
  playCalls = 0

  async play(): Promise<void> {
    this.playCalls += 1
  }

  pause(): void {
    this.pauseCalls += 1
  }

  load(): void {
    this.loadCalls += 1
  }

  addEventListener(): void {}
  removeEventListener(): void {}
}

function setup() {
  const created: WarmAudio[] = []
  const prefetcher = createPrefetcher({
    createAudio: () => {
      const audio = new WarmAudio()
      created.push(audio)
      return audio
    },
  })
  return { prefetcher, created }
}
describe('createPrefetcher', () => {
  it('loads the url ahead of time, muted and never played', () => {
    const { prefetcher, created } = setup()

    prefetcher.warm('http://a.tc.qq.com/x.mp3')

    const audio = created[0]!
    expect(audio.src).toBe('https://a.tc.qq.com/x.mp3')
    expect(audio.loadCalls).toBe(1)
    expect(audio.preload).toBe('auto')
    // A warm-up element that could be heard would be a second song playing.
    expect(audio.volume).toBe(0)
    expect(audio.muted).toBe(true)
    expect(audio.playCalls).toBe(0)
  })

  it('upgrades an insecure url, like the playback path does', () => {
    const { prefetcher, created } = setup()
    prefetcher.warm('http://ws.stream.qqmusic.qq.com/M500.mp3')
    expect(created[0]!.src.startsWith('https://')).toBe(true)
  })

  it('reuses one element across warm-ups instead of stacking downloads', () => {
    const { prefetcher, created } = setup()

    prefetcher.warm('https://a.test/one.mp3')
    prefetcher.warm('https://a.test/two.mp3')

    // One spare element is enough: the old download is aborted and the same
    // element is pointed at the new url.
    expect(created).toHaveLength(1)
    expect(created[0]!.src).toBe('https://a.test/two.mp3')
    expect(created[0]!.pauseCalls).toBeGreaterThan(0)
  })

  it('does nothing when asked for the url it already has', () => {
    const { prefetcher, created } = setup()

    prefetcher.warm('https://a.test/one.mp3')
    prefetcher.warm('https://a.test/one.mp3')

    expect(created).toHaveLength(1)
    expect(created[0]!.loadCalls).toBe(1)
  })

  it('releases the element on clear', () => {
    const { prefetcher, created } = setup()

    prefetcher.warm('https://a.test/one.mp3')
    prefetcher.clear()

    expect(created[0]!.src).toBe('')
  })

  it('expires a warm-up that outlives its usefulness', () => {
    vi.useFakeTimers()
    try {
      const { prefetcher, created } = setup()
      prefetcher.warm('https://a.test/one.mp3')

      // Signed urls do not stay valid forever; a stale download is wasted bytes.
      vi.advanceTimersByTime(5 * 60_000)

      expect(created[0]!.src).toBe('')
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('leaves a released element ready for the next warm-up', () => {
    const { prefetcher, created } = setup()

    prefetcher.warm('https://a.test/one.mp3')
    prefetcher.clear()
    prefetcher.warm('https://a.test/two.mp3')

    expect(created).toHaveLength(1)
    expect(created[0]!.src).toBe('https://a.test/two.mp3')
  })

  it('builds no element until something is warmed', () => {
    const { prefetcher, created } = setup()
    // An idle prefetcher must not hold a media element open.
    expect(created).toHaveLength(0)
    prefetcher.warm('https://a.test/one.mp3')
    expect(created).toHaveLength(1)
  })

  it('skips warm-ups when the host only offers the playback element', () => {
    const shared = new WarmAudio()
    const prefetcher = createPrefetcher({
      createAudio: () => shared,
      reject: candidate => candidate === shared,
    })

    prefetcher.warm('https://a.test/one.mp3')

    // Warming with the element that is playing would abort the song.
    expect(shared.src).toBe('')
    expect(shared.pauseCalls).toBe(0)
  })

  it('survives a factory that throws', () => {
    const prefetcher = createPrefetcher({
      createAudio: () => {
        throw new Error('no audio here')
      },
    })
    // Prefetching is an optimisation; a host without a spare element must not
    // break playback.
    expect(() => prefetcher.warm('https://a.test/one.mp3')).not.toThrow()
  })
})
