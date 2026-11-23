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

export function usePlayer() {
  const instance = engine()
  const state = shallowRef<PlayerSnapshot>(instance.getSnapshot())

  if (import.meta.client) {
    instance.subscribe((next) => {
      state.value = next
    })
  }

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
