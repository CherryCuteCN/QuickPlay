/**
 * Player engine behaviour.
 *
 * The engine is the only place that drives the audio element, so these tests
 * pin the parts that are easy to break silently: the retry budget refilling
 * after sustained playback, a slow resolve losing to a newer track, and a
 * quality change preserving the playhead. The element is a stub, which is what
 * `createAudio` exists for.
 */

import { describe, expect, it, vi } from 'vitest'
import { createPlayer } from '../../packages/player/src/engine/player'
import type { AudioQuality, QualityRequest } from '../../packages/providers/src/music/quality'
import type { PlayerTrack } from '../../packages/player/src/model/state'
import { createModePreference } from '../../packages/player/src/model/mode'
import type { ModePreference } from '../../packages/player/src/model/mode'
import { createVolumePreference } from '../../packages/player/src/model/volume'
import type { VolumePreference } from '../../packages/player/src/model/volume'
import type { AudioElementLike } from '../../packages/player/src/platform/audio'
import type { ResolvedStream } from '../../packages/player/src/engine/player'

class FakeAudio implements AudioElementLike {
  src = ''
  volume = 1
  muted = false
  currentTime = 0
  duration = 0
  preload = ''
  pauseCalls = 0
  /** Downloaded stretches, as the element would report them. */
  bufferedPairs: Array<[number, number]> = []
  readyState = 4
  playImpl: () => Promise<void> = async () => {}

  get buffered() {
    const pairs = this.bufferedPairs
    return {
      length: pairs.length,
      start: (index: number) => pairs[index]![0],
      end: (index: number) => pairs[index]![1],
    }
  }

  /** Replaces the downloaded stretches, then fires `progress` as a fetch would. */
  download(...pairs: Array<[number, number]>): void {
    this.bufferedPairs = pairs
    this.emit('progress')
  }
  private listeners = new Map<string, Set<() => void>>()

  async play(): Promise<void> {
    await this.playImpl()
  }

  pause(): void {
    this.pauseCalls += 1
    this.emit('pause')
  }

  load(): void {}

  addEventListener(type: string, listener: () => void): void {
    const set = this.listeners.get(type) ?? new Set()
    set.add(listener)
    this.listeners.set(type, set)
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener)
  }

  emit(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener()
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0
  }
}

function track(id: string): PlayerTrack {
  return {
    id,
    provider: 'qqmusic',
    name: id,
    artist: '',
    album: '',
    duration: 180,
    url: `https://example.test/${id}.mp3`,
    artwork: null,
  }
}

function setup(options: {
  resolve?: (id: string, quality: QualityRequest) => Promise<ResolvedStream | null>
  audio?: FakeAudio
  volume?: number | { volume: number, muted?: boolean }
  volumePreference?: VolumePreference
  mode?: ModePreference
  /** Extra elements the engine asks for (the prefetcher); null disables it. */
  spawnAudio?: () => FakeAudio
  prefetch?: boolean
  stallTimeoutMs?: number
} = {}) {
  const audio = options.audio ?? new FakeAudio()
  const resolveCalls: string[] = []
  const player = createPlayer({
    createAudio: options.spawnAudio ?? (() => audio),
    volume: options.volumePreference ?? options.volume,
    mode: options.mode,
    prefetch: options.prefetch,
    stallTimeoutMs: options.stallTimeoutMs,
    resolve: options.resolve
      ? async (source, quality) => {
          resolveCalls.push(`${source.id}@${quality}`)
          return options.resolve!(source.id, quality)
        }
      : undefined,
  })
  return { audio, player, resolveCalls }
}

describe('createPlayer', () => {
  it('starts idle with an empty snapshot', () => {
    const { player } = setup()
    const snapshot = player.getSnapshot()

    expect(snapshot.status).toBe('idle')
    expect(snapshot.track).toBeNull()
    expect(snapshot.activeId).toBeNull()
    expect(snapshot.position).toBe(0)
    expect(snapshot.error).toBeNull()
  })

  it('plays a track and reports it as active', async () => {
    const { player, audio } = setup()
    await player.play(track('a'))

    expect(audio.src).toBe('https://example.test/a.mp3')
    expect(player.getSnapshot().status).toBe('playing')
    expect(player.getSnapshot().activeId).toBe('a')
  })

  it('notifies subscribers and stops after unsubscribe', async () => {
    const { player } = setup()
    const seen: string[] = []
    const off = player.subscribe(snapshot => seen.push(snapshot.status))

    await player.play(track('a'))
    const afterPlay = seen.length
    off()
    player.pause()

    expect(afterPlay).toBeGreaterThan(0)
    expect(seen.length).toBe(afterPlay)
  })

  it('records requested, target and delivered quality separately', async () => {
    const { player } = setup({
      resolve: async () => ({
        url: 'https://example.test/a.mp3',
        target: 'lossless',
        delivered: 'high',
        shortfall: 'account',
        bitrateKbps: 320,
        format: 'mp3',
        available: ['lossless', 'high'],
      }),
    })

    await player.play(track('a'))
    const outcome = player.getQuality()

    // The default request follows the platform, and the host resolves that to
    // this track's own ceiling — which is the rung a shortfall message names.
    expect(outcome?.requested).toBe('auto')
    expect(outcome?.target).toBe('lossless')
    expect(outcome?.delivered).toBe('high')
    expect(outcome?.shortfall).toBe('account')
    expect(outcome?.bitrateKbps).toBe(320)
  })

  it('asks for the platform ceiling by default', async () => {
    const { player, resolveCalls } = setup({
      resolve: async () => ({ url: 'https://example.test/a.mp3', delivered: 'hires' }),
    })

    await player.play(track('a'))

    // A fixed default (128 kbps) silently capped every listener who never
    // opened settings, even on an account with a 24-bit master.
    expect(resolveCalls).toEqual(['a@auto'])
  })

  it('keeps a per-track pick out of the shared preference and drops it on the next song', async () => {
    const { player, resolveCalls } = setup({
      resolve: async (_id, quality) => ({
        url: 'https://example.test/a.mp3',
        delivered: quality === 'auto' ? 'high' : quality,
      }),
    })
    player.queue.replace([track('a'), track('b')])

    await player.playIndex(0)
    await player.setQuality('lossless')

    // The pick applies to this song; the standing preference is untouched, so a
    // later track is not held to a master it may not have.
    expect(player.quality.get()).toBe('auto')
    expect(resolveCalls).toContain('a@lossless')

    await player.next()
    expect(resolveCalls.at(-1)).toBe('b@auto')
    expect(player.getQuality()?.requested).toBe('auto')
  })

  it('re-resolves the current track when the shared preference changes', async () => {
    const { player, resolveCalls } = setup({
      resolve: async (_id, quality) => ({ url: 'https://example.test/a.mp3', delivered: quality === 'auto' ? 'high' : quality }),
    })
    await player.play(track('a'))

    // The settings page edits this preference; without following it here the
    // row looked broken while something was already playing.
    player.quality.set('standard')
    // The subscription re-resolves asynchronously (a fresh signed url), so give
    // the pending promise chain a tick to land.
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(resolveCalls.at(-1)).toBe('a@standard')
    expect(player.getQuality()?.requested).toBe('standard')
  })

  it('fails when the resolver returns nothing', async () => {
    const { player } = setup({ resolve: async () => null })
    await player.play(track('a'))

    expect(player.getSnapshot().status).toBe('error')
    expect(player.getSnapshot().error).toBe('stream url unavailable')
  })

  it('drops a resolve that loses to a newer track', async () => {
    let releaseFirst: (() => void) | null = null
    const slow = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const { player } = setup({
      resolve: async id => {
        if (id === 'slow') {
          await slow
          return { url: 'https://example.test/slow.mp3' }
        }
        return { url: `https://example.test/${id}.mp3` }
      },
    })

    const first = player.play(track('slow'))
    await player.play(track('fast'))
    releaseFirst!()
    await first

    // The stale resolution must not overwrite the track that won the race.
    expect(player.getSnapshot().activeId).toBe('fast')
  })

  it('retries once with a fresh url when play rejects', async () => {
    let attempt = 0
    const audio = new FakeAudio()
    audio.playImpl = async () => {
      attempt += 1
      if (attempt === 1)
        throw new Error('expired signature')
    }

    const { player, resolveCalls } = setup({
      audio,
      resolve: async () => ({ url: 'https://example.test/fresh.mp3' }),
    })

    await player.play(track('a'))

    expect(attempt).toBe(2)
    expect(resolveCalls).toHaveLength(2)
    expect(player.getSnapshot().status).toBe('playing')
  })

  it('gives up after the retry budget is spent', async () => {
    const audio = new FakeAudio()
    audio.playImpl = async () => {
      throw new Error('expired signature')
    }

    const { player, resolveCalls } = setup({
      audio,
      resolve: async () => ({ url: 'https://example.test/fresh.mp3' }),
    })

    await player.play(track('a'))

    // One initial resolve plus exactly one retry.
    expect(resolveCalls).toHaveLength(2)
    expect(player.getSnapshot().status).toBe('error')
  })

  it('refills the retry budget only after sustained playback', async () => {
    vi.useFakeTimers()
    try {
      let rejectNext = false
      const audio = new FakeAudio()
      audio.playImpl = async () => {
        if (rejectNext)
          throw new Error('expired signature')
      }

      const { player, resolveCalls } = setup({
        audio,
        resolve: async () => ({ url: 'https://example.test/fresh.mp3' }),
      })

      // Burn the budget on a first failing track, then succeed.
      rejectNext = true
      await player.play(track('a'))
      rejectNext = false
      await player.play(track('b'))
      const afterSuccess = resolveCalls.length

      // A long session hits one expiry per track, so the budget must come back.
      vi.advanceTimersByTime(10_000)

      rejectNext = true
      await player.play(track('c'))

      expect(resolveCalls.length).toBe(afterSuccess + 2)
      expect(player.getSnapshot().status).toBe('error')
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('keeps the playhead when the level changes mid-track', async () => {
    const { player, audio } = setup({
      resolve: async () => ({ url: 'https://example.test/a.mp3', delivered: 'standard' }),
    })

    await player.play(track('a'))
    audio.currentTime = 42
    audio.emit('timeupdate')

    await player.setQuality('lossless')

    expect(audio.currentTime).toBe(42)
    expect(player.getSnapshot().position).toBe(42)
    expect(player.getSnapshot().status).toBe('playing')
  })

  it('retries the same fixed quality after the provider served a lower tier', async () => {
    let masterAvailable = false
    const { player, resolveCalls } = setup({
      resolve: async (_track, quality) => quality === 'master' && masterAvailable
        ? { url: 'https://example.test/master.flac', delivered: 'master' }
        : { url: 'https://example.test/lossless.flac', delivered: 'lossless' },
    })

    await player.play(track('a'))
    await player.setQuality('master')
    expect(player.getQuality()).toMatchObject({ requested: 'master', delivered: 'lossless' })

    masterAvailable = true
    await player.setQuality('master')
    expect(player.getQuality()).toMatchObject({ requested: 'master', delivered: 'master' })
    const completed = resolveCalls.length
    await player.setQuality('master')
    expect(resolveCalls).toHaveLength(completed)
  })

  it('keeps a paused track paused across a level change', async () => {
    const { player, audio } = setup({
      resolve: async () => ({ url: 'https://example.test/a.mp3' }),
    })

    await player.play(track('a'))
    player.pause()
    await player.setQuality('high')

    expect(player.getSnapshot().status).toBe('paused')
    expect(audio.pauseCalls).toBeGreaterThan(0)
  })

  it('carries the platform tier menu into the snapshot', async () => {
    const tiers = [
      { id: 'flac', quality: 'lossless' as const, label: 'SQ 无损', bitrateKbps: null, format: 'flac', membership: 'vip' as const, available: true, reachable: false },
      { id: '320', quality: 'high' as const, label: 'HQ 320kbps', bitrateKbps: 320, format: 'mp3', membership: 'vip' as const, available: true, reachable: true },
      { id: '128', quality: 'standard' as const, label: '标准 128kbps', bitrateKbps: 128, format: 'mp3', membership: 'free' as const, available: true, reachable: true },
    ]
    const { player } = setup({
      resolve: async () => ({ url: 'https://example.test/a.mp3', delivered: 'high', tiers }),
    })

    await player.play(track('a'))

    // A locked tier stays in the menu: the row and its plan are the explanation,
    // and hiding it would look like the platform is broken.
    expect(player.getTiers()).toHaveLength(3)
    expect(player.getSnapshot().quality?.tiers).toHaveLength(3)
    expect(player.getTiers().find(tier => tier.id === 'flac')?.membership).toBe('vip')
  })

  it('cycles only through the levels the track can play', async () => {
    const tiers = [
      { id: 'flac', quality: 'lossless' as const, label: 'SQ', bitrateKbps: null, format: 'flac', membership: 'vip' as const, available: true, reachable: false },
      { id: '320', quality: 'high' as const, label: 'HQ', bitrateKbps: 320, format: 'mp3', membership: 'vip' as const, available: true, reachable: true },
      { id: '128', quality: 'standard' as const, label: '标准', bitrateKbps: 128, format: 'mp3', membership: 'free' as const, available: true, reachable: true },
    ]
    const { player } = setup({
      resolve: async (_source, quality) => ({
        url: 'https://example.test/a.mp3',
        // A stub provider cannot resolve `auto` itself, so it reports the rung
        // it actually served — which is what a real host does too.
        delivered: quality === 'auto' ? 'standard' : quality,
        tiers,
      }),
    })

    await player.play(track('a'))

    // standard → high, skipping the locked lossless rung entirely.
    expect(await player.cycleQuality()).toBe('high')
    // high wraps back to standard rather than landing on the VIP tier.
    expect(await player.cycleQuality()).toBe('standard')
    // Stepping backwards wraps the other way.
    expect(await player.cycleQuality(-1)).toBe('high')
  })

  it('advances the queue on ended and stops at the tail', async () => {
    const { player, audio } = setup()
    player.queue.replace([track('a'), track('b')])
    await player.playIndex(0)
    expect(player.getSnapshot().activeId).toBe('a')

    audio.emit('ended')
    await Promise.resolve()
    expect(player.getSnapshot().activeId).toBe('b')

    audio.emit('ended')
    await Promise.resolve()
    expect(player.getSnapshot().status).toBe('ended')
  })

  it('repeats the same track under single-loop', async () => {
    const { player, audio } = setup()
    player.queue.replace([track('a'), track('b')])
    player.setMode('one')
    await player.playIndex(0)

    audio.emit('ended')
    await Promise.resolve()

    expect(player.getSnapshot().activeId).toBe('a')
  })

  it('still moves on when the listener presses next under single-loop', async () => {
    const { player } = setup()
    player.queue.replace([track('a'), track('b')])
    player.setMode('one')
    await player.playIndex(0)

    await player.next()

    // Auto-advance loops the song, but a deliberate skip is a request for the
    // next one; a control that did nothing here would read as broken.
    expect(player.getSnapshot().activeId).toBe('b')
  })

  it('replays the current song when next is pressed at the tail of a single-loop queue', async () => {
    const { player, audio } = setup()
    player.queue.replace([track('a')])
    player.setMode('one')
    await player.playIndex(0)
    audio.currentTime = 90

    await player.next()

    expect(player.getSnapshot().activeId).toBe('a')
    expect(audio.currentTime).toBe(0)
    expect(player.getSnapshot().status).toBe('playing')
  })

  it('carries the play mode into the snapshot', async () => {
    const { player, audio } = setup()
    await player.play(track('a'))

    // The capsule paints this value, so it has to be in the snapshot the
    // engine already emits for every other control.
    expect(player.getSnapshot().mode).toBe('order')
    player.setMode('all')
    expect(player.getSnapshot().mode).toBe('all')

    audio.emit('ended')
    await Promise.resolve()
    expect(player.getSnapshot().activeId).toBe('a')
  })

  it('cycles the play mode order → all → one → shuffle → order', () => {
    const { player } = setup()

    expect(player.cycleMode()).toBe('all')
    expect(player.getSnapshot().mode).toBe('all')
    expect(player.cycleMode()).toBe('one')
    expect(player.cycleMode()).toBe('shuffle')
    expect(player.getSnapshot().mode).toBe('shuffle')
    expect(player.cycleMode()).toBe('order')
  })

  it('follows a play mode shared with another surface', () => {
    const preference = createModePreference({ storage: null })
    const { player } = setup({ mode: preference })

    preference.next()

    expect(player.getSnapshot().mode).toBe('all')
    expect(player.queue.mode).toBe('all')
  })

  it('keeps playing past the end of the queue under shuffle', async () => {
    const { player, audio } = setup()
    player.queue.replace([track('a'), track('b')])
    player.setMode('shuffle')
    await player.playIndex(0)

    // Shuffle is a looping mode: a queue that ran out is not the end of the
    // session, it is the start of another lap.
    audio.emit('ended')
    await Promise.resolve()
    expect(player.getSnapshot().activeId).toBe('b')

    audio.emit('ended')
    await Promise.resolve()
    expect(player.getSnapshot().status).not.toBe('ended')
  })

  it('publishes shuffle and its loop status to the OS panel', async () => {
    const states: { shuffle: boolean, repeat: string }[] = []
    const audio = new FakeAudio()
    const player = createPlayer({
      createAudio: () => audio,
      resolve: async () => ({ url: 'https://example.test/a.mp3' }),
      systemMedia: {
        sync: state => states.push({ shuffle: state.shuffle, repeat: state.repeat }),
        onCommand: () => () => {},
      },
    })
    await player.play(track('a'))

    player.setMode('shuffle')

    // A shuffled queue keeps going, so the panel must not show "no loop".
    expect(states.at(-1)).toEqual({ shuffle: true, repeat: 'all' })

    player.setMode('one')
    expect(states.at(-1)).toEqual({ shuffle: false, repeat: 'one' })
  })

  /**
   * The modes only mean anything when the queue holds more than the picked
   * song, so the walk itself is pinned here: a pick that carries its list must
   * advance through it, keep going at the end under a looping mode, and stop
   * under `order`.
   */
  describe('walking a queue', () => {
    function resolvedAll() {
      return setup({
        resolve: async id => ({ url: `https://example.test/${id}.mp3` }),
      })
    }

    /** Lets the advance's resolve → attach → play chain finish before asserting. */
    async function settle(): Promise<void> {
      // A macrotask rather than a counted run of microtasks: one advance can
      // resolve several entries (a gated one is skipped), and the number of
      // awaits in that chain is an implementation detail.
      await new Promise(resolve => setTimeout(resolve, 0))
    }

    it('advances through the whole queue under order and then stops', async () => {
      const { player, audio } = resolvedAll()
      player.queue.replace([track('a'), track('b'), track('c')])
      await player.playIndex(0)

      for (const expected of ['b', 'c']) {
        audio.emit('ended')
        await settle()
        expect(player.getSnapshot().activeId).toBe(expected)
      }

      audio.emit('ended')
      await settle()
      expect(player.getSnapshot().status).toBe('ended')
    })

    it('wraps to the head of the queue under list loop', async () => {
      const { player, audio } = resolvedAll()
      player.queue.replace([track('a'), track('b')])
      player.setMode('all')
      await player.playIndex(1)

      audio.emit('ended')
      await settle()

      expect(player.getSnapshot().activeId).toBe('a')
      expect(player.getSnapshot().status).not.toBe('ended')
    })

    it('steps over an entry that cannot be streamed', async () => {
      const { player, audio } = setup({
        resolve: async (id) => {
          if (id === 'b')
            throw new Error('VIP only')
          return { url: `https://example.test/${id}.mp3` }
        },
      })
      player.queue.replace([track('a'), track('b'), track('c')])
      await player.playIndex(0)

      audio.emit('ended')
      await settle()

      // One failure is a skip, not the end of the session: a single gated row in
      // a shelf must not stop playback for the rest of the list.
      expect(player.getSnapshot().activeId).toBe('c')
      expect(player.getSnapshot().status).toBe('playing')
    })

    it('reports an error when every remaining entry fails', async () => {
      const { player, audio } = setup({
        resolve: async (id) => {
          if (id === 'a')
            return { url: 'https://example.test/a.mp3' }
          throw new Error('VIP only')
        },
      })
      player.queue.replace([track('a'), track('b'), track('c')])
      await player.playIndex(0)

      audio.emit('ended')
      await settle()

      // Ending cleanly here would say the album finished, when what actually
      // happened is that the rest of it could not be played.
      expect(player.getSnapshot().status).toBe('error')
    })
  })

  it('clamps seek to the known duration', async () => {
    const { player, audio } = setup()
    await player.play(track('a'))
    audio.duration = 200
    audio.emit('loadedmetadata')

    player.seek(9999)
    expect(player.getSnapshot().position).toBe(200)

    player.seek(-5)
    expect(player.getSnapshot().position).toBe(0)
  })

  it('stops and clears the queue', async () => {
    const { player } = setup()
    player.queue.replace([track('a'), track('b')])
    await player.playIndex(0)

    player.stop()

    expect(player.getSnapshot().status).toBe('idle')
    expect(player.getSnapshot().track).toBeNull()
    expect(player.queue.tracks).toHaveLength(0)
    expect(player.getQuality()).toBeNull()
  })

  it('detaches every element listener on destroy', async () => {
    const { player, audio } = setup()
    await player.play(track('a'))
    expect(audio.listenerCount('timeupdate')).toBe(1)
    expect(audio.listenerCount('progress')).toBe(1)
    expect(audio.listenerCount('waiting')).toBe(1)

    player.destroy()
    expect(audio.listenerCount('timeupdate')).toBe(0)
    expect(audio.listenerCount('progress')).toBe(0)
    expect(audio.listenerCount('waiting')).toBe(0)
  })

  describe('buffering', () => {
    it('publishes the downloaded ranges as they arrive', async () => {
      const { player, audio } = setup()
      const seen: number[] = []
      player.subscribe(snapshot => seen.push(snapshot.buffered.at(-1)?.end ?? 0))

      await player.play(track('a'))
      audio.download([0, 20])
      audio.download([0, 45])

      expect(player.getSnapshot().buffered).toEqual([{ start: 0, end: 45 }])
      expect(player.getBuffered()).toEqual([{ start: 0, end: 45 }])
      // Each growth is a new snapshot, which is what moves the bar.
      expect(seen).toContain(20)
      expect(seen.at(-1)).toBe(45)
    })

    it('does not repaint for a range that barely moved', async () => {
      const { player, audio } = setup()
      await player.play(track('a'))

      let emissions = 0
      player.subscribe(() => { emissions += 1 })
      audio.download([0, 30])
      const afterFirst = emissions
      audio.download([0, 30.01])

      expect(emissions).toBe(afterFirst)
    })

    it('keeps a hole between two stretches', async () => {
      const { player, audio } = setup()
      await player.play(track('a'))

      // A seek forward leaves the old range behind the new one.
      audio.download([0, 20], [60, 90])

      expect(player.getSnapshot().buffered).toEqual([
        { start: 0, end: 20 },
        { start: 60, end: 90 },
      ])
    })

    it('drops the previous track\u2019s ranges on a track change', async () => {
      const { player, audio } = setup()
      player.queue.replace([track('a'), track('b')])
      await player.playIndex(0)
      audio.download([0, 60])
      expect(player.getSnapshot().buffered).toHaveLength(1)

      await player.next()

      // Ranges describe one file; carrying them into the next song would draw a
      // buffer that does not exist.
      expect(player.getSnapshot().buffered).toEqual([])
    })

    it('reports buffering when the stream runs dry, and recovers', async () => {
      const { player, audio } = setup()
      await player.play(track('a'))
      expect(player.getSnapshot().status).toBe('playing')

      // The element has data but has stalled: `waiting` with nothing ahead.
      audio.readyState = 2
      audio.download([0, 5])
      audio.currentTime = 5
      audio.emit('waiting')

      expect(player.getSnapshot().status).toBe('buffering')

      audio.readyState = 4
      audio.emit('canplay')

      // The listener never pressed pause, so a recovered stream plays on.
      expect(player.getSnapshot().status).toBe('playing')
    })

    it('does not call a wait a stall when there is runway left', async () => {
      const { player, audio } = setup()
      await player.play(track('a'))

      // Some hosts fire `waiting` for a frame on a seek inside downloaded track.
      audio.readyState = 2
      audio.download([0, 60])
      audio.currentTime = 10
      audio.emit('waiting')

      expect(player.getSnapshot().status).toBe('playing')
    })

    it('ignores a stall while a source is being attached', async () => {
      let release: (() => void) | null = null
      const audio = new FakeAudio()
      audio.playImpl = () => new Promise<void>((resolve) => {
        release = resolve
      })
      const { player } = setup({ audio, resolve: async () => ({ url: 'https://example.test/a.mp3' }) })

      const started = player.play(track('a'))
      // Let the resolve land, so the engine is inside `play()` rather than
      // still waiting for the host.
      await new Promise(resolve => setTimeout(resolve, 0))
      audio.readyState = 1
      audio.emit('waiting')
      release!()
      await started

      expect(player.getSnapshot().status).toBe('playing')
    })

    it('does not call a paused stream buffering', async () => {
      const { player, audio } = setup()
      await player.play(track('a'))
      player.pause()

      audio.readyState = 1
      audio.emit('waiting')

      // An element topping up its buffer under a pause the listener chose is not
      // a stall; showing a spinner there would be a state they cannot clear.
      expect(player.getSnapshot().status).toBe('paused')
    })

    it('resumes playing after a stall, and keeps a pause a pause', async () => {
      const { player, audio } = setup()
      await player.play(track('a'))

      audio.readyState = 2
      audio.emit('waiting')
      expect(player.getSnapshot().status).toBe('buffering')

      // The listener pauses mid-stall: the stall must not override the pause
      // when bytes finally arrive.
      player.pause()
      expect(player.getSnapshot().status).toBe('paused')

      audio.readyState = 4
      audio.emit('canplay')
      expect(player.getSnapshot().status).toBe('paused')

      await player.resume()
      expect(player.getSnapshot().status).toBe('playing')
    })

    it('leaves buffering once the stalled stream has been re-signed', async () => {
      vi.useFakeTimers()
      try {
        const { player, audio } = setup({
          stallTimeoutMs: 1000,
          resolve: async () => ({ url: 'https://example.test/a.mp3' }),
        })
        await player.play(track('a'))

        audio.readyState = 2
        audio.emit('waiting')
        expect(player.getSnapshot().status).toBe('buffering')

        await vi.advanceTimersByTimeAsync(1000)

        // The retry attached a fresh source; a player stuck on "buffering" after
        // recovering is the exact bug this pins.
        expect(player.getSnapshot().status).toBe('playing')
      }
      finally {
        vi.useRealTimers()
      }
    })

    it('re-signs a stream that stays dry past the timeout', async () => {
      vi.useFakeTimers()
      try {
        const { player, audio, resolveCalls } = setup({
          stallTimeoutMs: 1000,
          resolve: async () => ({ url: 'https://example.test/a.mp3' }),
        })
        await player.play(track('a'))
        const before = resolveCalls.length

        audio.readyState = 2
        audio.emit('waiting')
        expect(player.getSnapshot().status).toBe('buffering')

        await vi.advanceTimersByTimeAsync(1000)

        // A url that stalled forever is usually one that expired; the engine
        // re-signs rather than leaving the pill spinning.
        expect(resolveCalls.length).toBeGreaterThan(before)
      }
      finally {
        vi.useRealTimers()
      }
    })

    it('cancels the watchdog when the stream recovers on its own', async () => {
      vi.useFakeTimers()
      try {
        const { player, audio, resolveCalls } = setup({
          stallTimeoutMs: 1000,
          resolve: async () => ({ url: 'https://example.test/a.mp3' }),
        })
        await player.play(track('a'))
        const before = resolveCalls.length

        audio.readyState = 2
        audio.emit('waiting')
        audio.readyState = 4
        audio.emit('canplay')

        await vi.advanceTimersByTimeAsync(5000)

        expect(resolveCalls.length).toBe(before)
        expect(player.getSnapshot().status).toBe('playing')
      }
      finally {
        vi.useRealTimers()
      }
    })

    it('treats a stall as playing for the OS panel', async () => {
      const synced: string[] = []
      const audio = new FakeAudio()
      const player = createPlayer({
        createAudio: () => audio,
        resolve: async () => ({ url: 'https://example.test/a.mp3' }),
        systemMedia: {
          sync: state => synced.push(state.status),
          onCommand: () => () => {},
        },
      })
      await player.play(track('a'))

      audio.readyState = 2
      audio.emit('waiting')

      // The listener never paused; showing "paused" in the OS panel would be a
      // state they cannot explain.
      expect(synced.at(-1)).toBe('playing')
    })
  })

  describe('prefetching the next track', () => {
    /**
     * A host with a real element factory.
     *
     * The engine takes the first element the factory returns as its playback
     * element — that is what `createAudio` means — so the tests below keep that
     * first one and treat everything after it as a warm-up.
     */
    function host(resolve: (id: string) => Promise<ResolvedStream | null>, options: { prefetch?: boolean } = {}) {
      const created: FakeAudio[] = []
      const player = createPlayer({
        createAudio: () => {
          const next = new FakeAudio()
          created.push(next)
          return next
        },
        prefetch: options.prefetch,
        resolve: (source) => resolve(source.id),
      })
      return { player, created, playback: () => created[0]!, spares: () => created.slice(1) }
    }

    it('warms the track auto-advance would play', async () => {
      const { player, playback, spares } = host(async id => ({ url: `https://example.test/${id}.mp3` }))
      player.queue.replace([track('a'), track('b')])

      await player.playIndex(0)
      // Prefetching runs behind a promise chain of its own.
      await new Promise(resolve => setTimeout(resolve, 0))

      expect(spares().map(spare => spare.src)).toContain('https://example.test/b.mp3')
      // The playback element must never be touched by the warm-up.
      expect(playback().src).toBe('https://example.test/a.mp3')
    })

    it('does not warm anything at the tail of a non-looping queue', async () => {
      const { player, spares } = host(async id => ({ url: `https://example.test/${id}.mp3` }))
      player.queue.replace([track('a')])

      await player.playIndex(0)
      await new Promise(resolve => setTimeout(resolve, 0))

      expect(spares()).toHaveLength(0)
    })

    it('warms the first track again under a looping queue', async () => {
      const { player, spares } = host(async id => ({ url: `https://example.test/${id}.mp3` }))
      player.queue.replace([track('a')])
      player.setMode('all')

      await player.playIndex(0)
      await new Promise(resolve => setTimeout(resolve, 0))

      // A one-entry loop replays the same file, which is already cached; the
      // prefetcher is told so explicitly and skips the duplicate.
      expect(spares().every(spare => spare.src === '')).toBe(true)
    })

    it('stops the warm-up once its track is the one playing', async () => {
      const { player, spares } = host(async id => ({ url: `https://example.test/${id}.mp3` }))
      player.queue.replace([track('a'), track('b')])

      await player.playIndex(0)
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(spares()[0]!.src).toBe('https://example.test/b.mp3')

      await player.next()

      // The real element is now fetching the same bytes; keeping the warm-up
      // alive would download the file twice.
      expect(spares()[0]!.src).toBe('')
    })

    it('can be turned off', async () => {
      const { player, spares } = host(async id => ({ url: `https://example.test/${id}.mp3` }), { prefetch: false })
      player.queue.replace([track('a'), track('b')])

      await player.playIndex(0)
      await new Promise(resolve => setTimeout(resolve, 0))

      expect(spares()).toHaveLength(0)
    })
  })

  describe('degrading past a tier that does not exist', () => {
    /** A menu as the host reports it: best first, only what it says is playable. */
    const menu = (...qualities: AudioQuality[]) => (
      qualities.map(quality => ({
        id: quality,
        quality,
        label: quality,
        bitrateKbps: null,
        format: 'flac',
        membership: 'svip' as const,
        available: true,
        reachable: true,
      }))
    )

    /**
     * A host that resolves `auto` to the top of `available` itself, the way the
     * real one does, and serves a url keyed on the rung it actually delivered.
     *
     * Keying the url on the *request* would let a stub look healthy while the
     * engine still believed it was playing Hi-Res.
     */
    function host(available: AudioQuality[], calls: string[]) {
      return async (_id: string, quality: QualityRequest) => {
        calls.push(quality)
        const delivered: AudioQuality = quality === 'auto'
          ? available[0]!
          : quality
        return {
          url: `https://example.test/${delivered}.flac`,
          target: available[0],
          delivered,
          available,
          tiers: menu(...available),
        }
      }
    }

    it('walks down the ladder when a signed rung has no file behind it', async () => {
      // The bug this pins: a super-member request resolved to Hi-Res, the url was
      // signed, and the file was not there. The engine used to re-sign the same
      // rung and then give up, so the track never reached the SQ it does have.
      const audio = new FakeAudio()
      /** Rungs the element refused, as a dead CDN entry would. */
      const dead = new Set(['master', 'hires', 'lossless'])
      audio.playImpl = async () => {
        const rung = audio.src.slice('https://example.test/'.length, -'.flac'.length)
        if (dead.has(rung))
          throw new Error('404')
      }
      const calls: string[] = []
      const { player } = setup({ audio, resolve: host(['master', 'hires', 'lossless', 'high', 'standard'], calls) })

      await player.play(track('a'))

      // master, one re-sign of the same rung, then down to the first that plays.
      expect(calls).toEqual(['auto', 'auto', 'hires', 'lossless', 'high'])
      expect(player.getSnapshot().status).toBe('playing')
      expect(player.getQuality()?.delivered).toBe('high')
      expect(audio.src).toBe('https://example.test/high.flac')
    })

    it('keeps naming the level that was asked for, not the one forced down', async () => {
      const audio = new FakeAudio()
      audio.playImpl = async () => {
        if (audio.src.includes('hires'))
          throw new Error('404')
      }
      const calls: string[] = []
      const { player } = setup({ audio, resolve: host(['hires', 'lossless', 'high'], calls) })

      await player.play(track('a'))

      // The capsule reads these: the ask stays `auto`, it settled on Hi-Res, and
      // the stream is honest that it landed on SQ instead.
      expect(player.getQuality()?.requested).toBe('auto')
      expect(player.getQuality()?.target).toBe('hires')
      expect(player.getQuality()?.delivered).toBe('lossless')
      expect(player.getSnapshot().status).toBe('playing')
    })

    it('blames the library once a descent proves the rung has no file', async () => {
      const audio = new FakeAudio()
      audio.playImpl = async () => {
        if (audio.src.includes('hires'))
          throw new Error('404')
      }
      const { player } = setup({ audio, resolve: host(['hires', 'lossless'], []) })

      await player.play(track('a'))

      // Not a plan problem: nothing about subscribing would change this, so the
      // badge must stay calm and the sheet states it plainly.
      expect(player.getQuality()?.shortfall).not.toBe('account')
    })

    it('stops walking as soon as a rung plays', async () => {
      const audio = new FakeAudio()
      audio.playImpl = async () => {
        if (audio.src.includes('hires'))
          throw new Error('404')
      }
      const calls: string[] = []
      const { player } = setup({ audio, resolve: host(['hires', 'lossless', 'high'], calls) })

      await player.play(track('a'))

      // hires (dead) → lossless (plays). The rung below is never asked for.
      expect(calls).toEqual(['auto', 'auto', 'lossless'])
    })

    it('never descends into the spatial mix', async () => {
      const audio = new FakeAudio()
      audio.playImpl = async () => {
        if (!audio.src.includes('standard'))
          throw new Error('404')
      }
      const calls: string[] = []
      const { player } = setup({ audio, resolve: host(['atmos', 'hires', 'standard'], calls) })

      await player.play(track('a'))

      // A different mix is not a downgrade: stereo is the honest landing, so the
      // surround render is never even offered as a step down.
      expect(calls).not.toContain('atmos')
      expect(player.getQuality()?.delivered).toBe('standard')
    })

    it('fails the track when nothing on the menu plays', async () => {
      const audio = new FakeAudio()
      audio.playImpl = async () => {
        throw new Error('404')
      }
      const { player } = setup({ audio, resolve: host(['hires', 'lossless'], []) })

      await player.play(track('a'))

      expect(player.getSnapshot().status).toBe('error')
      expect(player.getSnapshot().error).toBe('stream failed')
    })

    it('does not carry a descent into the next track', async () => {
      const audio = new FakeAudio()
      audio.playImpl = async () => {
        if (audio.src.includes('hires'))
          throw new Error('404')
      }
      const calls: string[] = []
      const { player } = setup({ audio, resolve: host(['hires', 'lossless'], calls) })

      // The first track's Hi-Res is dead, so it plays SQ.
      await player.play(track('a'))
      expect(player.getQuality()?.delivered).toBe('lossless')

      // The next track asks for the top again: one dead rung is not a reason to
      // cap the rest of the queue.
      await player.next()
      calls.length = 0
      await player.play(track('b'))
      expect(calls[0]).toBe('auto')
      expect(player.getQuality()?.target).toBe('hires')
    })
  })

  describe('volume', () => {
    it('applies the initial level to the element and the snapshot', () => {
      const { player, audio } = setup({ volume: { volume: 0.4, muted: true } })

      expect(audio.volume).toBe(0.4)
      expect(audio.muted).toBe(true)
      expect(player.getSnapshot().volume).toBe(0.4)
      expect(player.getSnapshot().muted).toBe(true)
    })

    it('drives the element from the shared preference', () => {
      const preference = createVolumePreference({ storage: null, initial: { volume: 0.8 } })
      const { player, audio } = setup({ volumePreference: preference })

      player.setVolume(0.25)
      expect(audio.volume).toBe(0.25)
      expect(preference.get().volume).toBe(0.25)
    })

    it('follows a change made outside the engine', () => {
      const preference = createVolumePreference({ storage: null, initial: { volume: 1 } })
      const { player, audio } = setup({ volumePreference: preference })

      // Another surface (settings window, OS panel) moves the shared level.
      preference.set(0.3)

      expect(audio.volume).toBe(0.3)
      expect(player.getSnapshot().volume).toBe(0.3)
    })

    it('exposes the same preference it drives', () => {
      const preference = createVolumePreference({ storage: null })
      const { player } = setup({ volumePreference: preference })

      expect(player.volume).toBe(preference)
    })

    it('toggles mute and nudges without losing the level', () => {
      const { player, audio } = setup({ volume: 0.5 })

      player.toggleMuted()
      expect(audio.muted).toBe(true)
      expect(player.volume.get().volume).toBe(0.5)

      player.nudgeVolume(0.2)
      expect(audio.muted).toBe(false)
      expect(player.volume.get().volume).toBeCloseTo(0.7)
    })

    it('clamps a setter call instead of trusting the caller', () => {
      const { player, audio } = setup()

      player.setVolume(4)
      expect(audio.volume).toBe(1)
      player.setVolume(Number.NaN)
      expect(audio.volume).toBe(1)
    })

    it('does not let a level change disturb playback', async () => {
      const { player, audio } = setup({
        resolve: async () => ({ url: 'https://example.test/a.mp3' }),
      })

      await player.play(track('a'))
      player.setVolume(0.2)

      // The stream must not be re-resolved or re-attached for a gain change.
      expect(audio.src).toBe('https://example.test/a.mp3')
      expect(player.getSnapshot().status).toBe('playing')
      expect(player.getSnapshot().activeId).toBe('a')
    })

    it('stops following the preference after destroy', () => {
      const preference = createVolumePreference({ storage: null, initial: { volume: 0.6 } })
      const { player, audio } = setup({ volumePreference: preference })

      player.destroy()
      preference.set(0.1)

      // The element is gone; a late write to it would throw on a real element.
      expect(audio.volume).toBe(0.6)
    })
  })
})
