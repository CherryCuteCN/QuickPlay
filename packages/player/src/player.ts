/**
 * Playback engine.
 *
 * Owns the audio element, the queue, and one immutable snapshot that subscribers
 * read. No framework imports: the renderer passes in the audio element factory
 * (usually `() => new Audio()`), so the same code runs in tests with a stub.
 */

import type { AudioElementLike } from './audio'
import { createQueue, type PlayerQueue, type QueueOptions, type RepeatMode } from './queue'
import type { PlayerListener, PlayerSnapshot, PlayerStatus, PlayerTrack } from './state'

export interface PlayerOptions extends QueueOptions {
  /** Builds the audio element. Defaults to `new Audio()` when a DOM exists. */
  createAudio?: () => AudioElementLike
  /** Initial volume, 0..1. Defaults to 1. */
  volume?: number
  /** Called when a track finishes and the queue has no next track. */
  onEnded?: (track: PlayerTrack) => void
}

export interface Player {
  readonly queue: PlayerQueue
  /** Current snapshot. Never mutated in place. */
  getSnapshot(): PlayerSnapshot
  /** Subscribes to snapshot changes. Returns an unsubscribe function. */
  subscribe(listener: PlayerListener): () => void
  /** Loads and plays a single track, replacing the queue. */
  play(track: PlayerTrack): Promise<void>
  /** Plays the current queue entry, or the given index. */
  playIndex(index?: number): Promise<void>
  pause(): void
  /** Resumes a paused track. */
  resume(): Promise<void>
  toggle(): Promise<void>
  /** Moves to the next queue entry, stopping at the end unless repeat is on. */
  next(): Promise<void>
  previous(): Promise<void>
  /** Jumps to a position in seconds, clamped to the known duration. */
  seek(position: number): void
  setVolume(volume: number): void
  setMuted(muted: boolean): void
  setRepeat(mode: RepeatMode): void
  setShuffle(enabled: boolean): void
  /** Stops playback and clears the queue. */
  stop(): void
  /** Releases the audio element. The player is unusable afterwards. */
  destroy(): void
}

export function createPlayer(options: PlayerOptions = {}): Player {
  const audio = options.createAudio
    ? options.createAudio()
    : (new Audio() as unknown as AudioElementLike)

  const queue = createQueue(options)
  const listeners = new Set<PlayerListener>()

  let status: PlayerStatus = 'idle'
  let track: PlayerTrack | null = null
  let position = 0
  let duration = 0
  let volume = clamp(options.volume ?? 1)
  let muted = false
  let error: string | null = null
  let destroyed = false
  let snapshot: PlayerSnapshot = build()

  audio.volume = volume
  audio.muted = muted

  function build(): PlayerSnapshot {
    return {
      status,
      track,
      position,
      duration,
      volume,
      muted,
      activeId: track?.id ?? null,
      error,
    }
  }

  function emit() {
    snapshot = build()
    for (const listener of listeners) listener(snapshot)
  }

  function setStatus(next: PlayerStatus) {
    if (status === next) return
    status = next
    emit()
  }

  function fail(reason: unknown) {
    error = reason instanceof Error ? reason.message : String(reason)
    setStatus('error')
  }

  async function start(next: PlayerTrack) {
    error = null
    track = next
    position = 0
    duration = next.duration ?? 0
    setStatus('loading')
    audio.src = next.url
    audio.load()
    try {
      await audio.play()
      if (status === 'loading') setStatus('playing')
    }
    catch (reason) {
      fail(reason)
    }
  }

  function pause() {
    audio.pause()
    if (status === 'playing') setStatus('paused')
  }

  async function resume() {
    if (!track) return
    await audio.play().catch(fail)
  }

  function stop() {
    audio.pause()
    audio.src = ''
    queue.clear()
    track = null
    position = 0
    duration = 0
    error = null
    setStatus('idle')
    emit()
  }

  const onTimeUpdate = () => {
    if (destroyed) return
    position = audio.currentTime
    emit()
  }

  const onLoadedMetadata = () => {
    if (destroyed) return
    duration = Number.isFinite(audio.duration) ? audio.duration : (track?.duration ?? 0)
    emit()
  }

  const onPlaying = () => {
    if (!destroyed) setStatus('playing')
  }

  const onPause = () => {
    if (!destroyed && status === 'playing') setStatus('paused')
  }

  const onEnded = () => {
    if (destroyed) return
    if (queue.repeat === 'one') {
      audio.currentTime = 0
      void audio.play().catch(fail)
      return
    }
    const upcoming = queue.next()
    if (upcoming) {
      void start(upcoming)
      return
    }
    position = duration
    setStatus('ended')
    if (track) options.onEnded?.(track)
  }

  const onError = () => {
    if (!destroyed) fail('audio failed to load')
  }

  audio.addEventListener('timeupdate', onTimeUpdate)
  audio.addEventListener('loadedmetadata', onLoadedMetadata)
  audio.addEventListener('playing', onPlaying)
  audio.addEventListener('pause', onPause)
  audio.addEventListener('ended', onEnded)
  audio.addEventListener('error', onError)

  return {
    queue,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async play(next) {
      queue.replace([next])
      await start(next)
    },
    async playIndex(index) {
      const next = index === undefined ? queue.current() : queue.jump(index)
      if (next) await start(next)
    },
    pause,
    resume,
    async toggle() {
      if (status === 'playing') pause()
      else await resume()
    },
    async next() {
      const upcoming = queue.next()
      if (upcoming) await start(upcoming)
      else stop()
    },
    async previous() {
      const upcoming = queue.previous()
      if (upcoming) await start(upcoming)
      else audio.currentTime = 0
    },
    seek(target) {
      const limit = duration || track?.duration || 0
      position = limit > 0 ? clamp(target, 0, limit) : Math.max(target, 0)
      audio.currentTime = position
      emit()
    },
    setVolume(next) {
      volume = clamp(next)
      audio.volume = volume
      emit()
    },
    setMuted(next) {
      muted = next
      audio.muted = next
      emit()
    },
    setRepeat(mode) {
      queue.setRepeat(mode)
      emit()
    },
    setShuffle(enabled) {
      queue.setShuffle(enabled)
      emit()
    },
    stop,
    destroy() {
      destroyed = true
      audio.removeEventListener('timeupdate', onTimeUpdate)
      audio.removeEventListener('loadedmetadata', onLoadedMetadata)
      audio.removeEventListener('playing', onPlaying)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('error', onError)
      audio.pause()
      audio.src = ''
      listeners.clear()
    },
  }
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(Math.max(value, min), max)
}
