/**
 * The app's single playback surface.
 *
 * Owns one player instance for the renderer, resolves stream urls through the
 * provider bridge in the main process, and hands the OS media panel either the
 * Chromium MediaSession API (macOS / Windows) or the Linux MPRIS bridge.
 *
 * Everything the UI needs is reactive: `state` mirrors the engine snapshot, and
 * `play` accepts a catalog song from anywhere in the app.
 */

import { createPlayer, type Player, type PlayerSnapshot, type PlayerTrack, type SystemMediaBridge, toTrack } from '@quickplay/player'
import type { Song } from '@quickplay/providers'

export interface PlayRequest {
  song: Song
  /** Cover from the catalog hit; QQ's song payload does not carry one. */
  artwork?: string | null
  quality?: 'low' | 'standard' | 'high' | 'lossless'
}

let player: Player | null = null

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
 * Re-resolves a track's stream.
 *
 * Signed urls expire, so a long pause or a network drop needs a fresh one. The
 * engine calls this before retrying and resumes where the listener had reached.
 */
async function resolveUrl(track: PlayerTrack): Promise<string | null> {
  if (track.provider !== 'qqmusic')
    return null
  const playback = await window.quickplay?.providers.qqmusic.play(track.id)
  return playback?.url ?? null
}

export function engine(): Player {
  player ??= createPlayer({
    volume: 1,
    resolveUrl,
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
  const playback = await bridge.providers.qqmusic.play(request.song.id, request.quality ?? 'standard')
  if (!playback)
    return false
  const track = toTrack({ ...request.song, artwork: request.artwork ?? playback.artwork }, playback.url)
  await engine().play(track)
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
    play: playSong,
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
