/**
 * The app's single playback surface.
 *
 * Owns one player instance for the renderer, resolves stream urls through the
 * provider bridge in the main process, and hands the OS media panel either the
 * Chromium MediaSession API (macOS / Windows) or the Linux MPRIS bridge.
 *
 * Quality lives here too: the selected level is shared across windows through
 * `localStorage`, the engine re-resolves through it on every start and retry,
 * and the snapshot reports what the provider actually delivered.
 */

import {
  artworkUrl,
  createPlayer,
  createQualityPreference,
  type Player,
  type PlayerSnapshot,
  type PlayerTrack,
  type ResolvedStream,
  type SystemMediaBridge,
  toTrack,
} from '@quickplay/player'
import type { AudioQuality, Song } from '@quickplay/providers'
import type { PlayPayload } from '#shared/player'

export interface PlayRequest {
  song: Song
  /** Cover from the catalog hit; QQ's song payload does not carry one. */
  artwork?: string | null
  /** Overrides the saved level for this one request. */
  quality?: AudioQuality
}

let player: Player | null = null

/** One preference instance, so the settings page and the engine never diverge. */
const qualityPreference = createQualityPreference()

/** The desktop bridge, present in Electron and absent in a plain browser tab. */
function systemMediaBridge(): SystemMediaBridge | undefined {
  const desktop = window.quickplay
  if (!desktop?.media)
    return undefined
  // Only Linux needs the main-process bridge; macOS and Windows are covered by
  // `navigator.mediaSession`, which the player package drives directly.
  if (desktop.platform !== 'linux')
    return undefined
  return {
    sync: state => desktop.media.sync(state),
    onCommand: listener => desktop.media.onCommand(listener),
  }
}

/**
 * Resolves a stream for a track at the selected level.
 *
 * The engine calls this on every start, retry, and quality change, because
 * signed urls expire. The main process owns the credential and the provider's
 * quality ladder; this only adapts the reply to the engine's shape.
 */
async function resolveStream(track: PlayerTrack, quality: AudioQuality): Promise<ResolvedStream | null> {
  if (track.provider !== 'qqmusic')
    return null
  const playback = await window.quickplay?.providers.qqmusic.play(track.id, quality)
  if (!playback)
    return null
  return {
    url: playback.url,
    delivered: playback.delivered,
    bitrateKbps: playback.bitrateKbps,
    format: playback.format,
    available: playback.available,
  }
}

export function engine(): Player {
  player ??= createPlayer({
    volume: 1,
    resolve: resolveStream,
    quality: qualityPreference,
    systemMedia: systemMediaBridge(),
  })
  return player
}

/**
 * Starts playback for a catalog song.
 *
 * The stream is resolved up front so a VIP-only track fails here, where the UI
 * can say why, instead of surfacing as an opaque media element error.
 */
export async function playSong(request: PlayRequest): Promise<boolean> {
  const bridge = window.quickplay
  if (!bridge)
    return false
  const quality = request.quality ?? qualityPreference.get()
  const playback = await bridge.providers.qqmusic.play(request.song.id, quality)
  if (!playback)
    return false
  const instance = engine()
  // Keep the engine's preference in step with a per-request override, so a retry
  // re-resolves at the level that actually started playing.
  if (request.quality && request.quality !== qualityPreference.get())
    instance.quality.set(request.quality)
  const track = toTrack(
    { ...request.song, artwork: request.artwork ?? playback.artwork },
    playback.url,
  )
  await instance.play(track)
  return true
}

/**
 * Starts playback for a track handed over by another window.
 *
 * The capsule never sees the catalog `Song`, so this builds the engine track
 * straight from the flat payload. The stream is resolved up front for the same
 * reason as `playSong`: a VIP-only track should fail where the pill can say so.
 */
export async function playTrackPayload(request: PlayPayload): Promise<boolean> {
  const bridge = window.quickplay
  if (!bridge)
    return false
  if (request.provider !== 'qqmusic')
    return false
  const playback = await bridge.providers.qqmusic.play(request.id, qualityPreference.get())
  if (!playback)
    return false
  const track: PlayerTrack = {
    id: request.id,
    provider: request.provider,
    name: request.name,
    artist: request.artist,
    album: request.album,
    duration: request.duration,
    url: playback.url,
    artwork: artworkUrl(request.artwork ?? playback.artwork),
  }
  await engine().play(track)
  return true
}

export function usePlayer() {
  if (!import.meta.client)
    return inertPlayer()
  const instance = engine()
  const state = shallowRef<PlayerSnapshot>(instance.getSnapshot())

  instance.subscribe((next) => {
    state.value = next
  })

  return {
    state: readonly(state),
    /** Selected level; changes take effect on the next track or immediately mid-stream. */
    quality: qualityPreference,
    play: playSong,
    setQuality: (quality: AudioQuality) => instance.setQuality(quality),
    toggle: () => instance.toggle(),
    pause: () => instance.pause(),
    resume: () => instance.resume(),
    next: () => instance.next(),
    previous: () => instance.previous(),
    seek: (seconds: number) => instance.seek(seconds),
    setVolume: (value: number) => instance.setVolume(value),
    setMuted: (value: boolean) => instance.setMuted(value),
    setRepeat: (mode: 'off' | 'all' | 'one') => instance.setRepeat(mode),
    setShuffle: (enabled: boolean) => instance.setShuffle(enabled),
    stop: () => instance.stop(),
  }
}

/**
 * The idle shape the prerendered capsule paints before the engine exists.
 *
 * The player route is prerendered, so its setup runs on Node where there is no
 * audio element. Returning the same idle snapshot the engine starts from keeps
 * the server HTML and the first client render identical, and every control is a
 * no-op until hydration binds the real engine.
 */
function idleSnapshot(): PlayerSnapshot {
  return {
    status: 'idle',
    track: null,
    position: 0,
    duration: 0,
    volume: 1,
    muted: false,
    activeId: null,
    error: null,
    quality: null,
  }
}

function inertPlayer() {
  return {
    state: readonly(shallowRef<PlayerSnapshot>(idleSnapshot())),
    quality: qualityPreference,
    play: async () => false,
    setQuality: async () => {},
    toggle: async () => {},
    pause: () => {},
    resume: async () => {},
    next: async () => {},
    previous: async () => {},
    seek: () => {},
    setVolume: () => {},
    setMuted: () => {},
    setRepeat: () => {},
    setShuffle: () => {},
    stop: () => {},
  }
}
