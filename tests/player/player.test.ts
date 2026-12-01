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
import { createRepeatPreference } from '../../packages/player/src/model/repeat'
import type { RepeatPreference } from '../../packages/player/src/model/repeat'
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
  playImpl: () => Promise<void> = async () => {}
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
  repeat?: RepeatPreference
} = {}) {
  const audio = options.audio ?? new FakeAudio()
  const resolveCalls: string[] = []
  const player = createPlayer({
    createAudio: () => audio,
    volume: options.volumePreference ?? options.volume,
    repeat: options.repeat,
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

  it('repeats the same track under repeat one', async () => {
    const { player, audio } = setup()
    player.queue.replace([track('a'), track('b')])
    player.setRepeat('one')
    await player.playIndex(0)

    audio.emit('ended')
    await Promise.resolve()

    expect(player.getSnapshot().activeId).toBe('a')
  })

  it('still moves on when the listener presses next under repeat one', async () => {
    const { player } = setup()
    player.queue.replace([track('a'), track('b')])
    player.setRepeat('one')
    await player.playIndex(0)

    await player.next()

    // Auto-advance loops the song, but a deliberate skip is a request for the
    // next one; a control that did nothing here would read as broken.
    expect(player.getSnapshot().activeId).toBe('b')
  })

  it('replays the current song when next is pressed at the tail of a repeat-one queue', async () => {
    const { player, audio } = setup()
    player.queue.replace([track('a')])
    player.setRepeat('one')
    await player.playIndex(0)
    audio.currentTime = 90

    await player.next()

    expect(player.getSnapshot().activeId).toBe('a')
    expect(audio.currentTime).toBe(0)
    expect(player.getSnapshot().status).toBe('playing')
  })

  it('carries the repeat mode into the snapshot', async () => {
    const { player, audio } = setup()
    await player.play(track('a'))

    // The capsule paints this value, so it has to be in the snapshot the
    // engine already emits for every other control.
    expect(player.getSnapshot().repeat).toBe('off')
    player.setRepeat('all')
    expect(player.getSnapshot().repeat).toBe('all')

    audio.emit('ended')
    await Promise.resolve()
    expect(player.getSnapshot().activeId).toBe('a')
  })

  it('cycles the repeat mode order → all → one → order', () => {
    const { player } = setup()

    expect(player.cycleRepeat()).toBe('all')
    expect(player.getSnapshot().repeat).toBe('all')
    expect(player.cycleRepeat()).toBe('one')
    expect(player.cycleRepeat()).toBe('off')
  })

  it('follows a repeat preference shared with another surface', () => {
    const preference = createRepeatPreference({ storage: null })
    const { player } = setup({ repeat: preference })

    preference.next()

    expect(player.getSnapshot().repeat).toBe('all')
    expect(player.queue.repeat).toBe('all')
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

    player.destroy()
    expect(audio.listenerCount('timeupdate')).toBe(0)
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
