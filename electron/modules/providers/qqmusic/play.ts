/**
 * QQ Music playback resolution for the host.
 *
 * The renderer cannot call QQ itself: the page CSP only permits the app scheme,
 * and the vkey endpoint sends no CORS headers. It also must never hold the
 * credential. So the main process resolves the signed stream url (plus the cover
 * the OS media panel needs) and hands back only that.
 *
 * Quality is resolved through the shared ladder in `@quickplay/providers`: the
 * provider probes all four of its tiers in one request, then walks down from the
 * requested rung so a free account asking for lossless still gets audio. What
 * actually came back is reported, never assumed.
 *
 * Urls expire, so this resolves again before every retry — it is never cached.
 */

import {
  audioQualities,
  DEFAULT_AUDIO_QUALITY,
  normalizeAudioQuality,
  planAudioQuality,
  QQMusicClient,
  QUALITY_OF,
  QUALITY_SPEC,
  type AudioQuality,
  type QQMusicPlayQuality,
  type QQMusicSong,
} from '@quickplay/providers'
import type { QQMusicPlayback } from './contract.js'
import { savedCredential } from './store.js'

let music: QQMusicClient | null = null

function client(): QQMusicClient {
  if (!music) {
    music = new QQMusicClient({ credential: savedCredential() })
    return music
  }
  // Sign-in state lives on disk and can change while the app runs.
  music.setCredential(savedCredential())
  return music
}

/** QQ serves album covers from a fixed CDN pattern keyed by album mid. */
function albumCover(mid: string | undefined): string | null {
  if (!mid || !/^[0-9A-Za-z]+$/.test(mid))
    return null
  return `https://y.gtimg.cn/music/photo_new/T002R300x300M000${mid}.jpg`
}

/**
 * Resolves a stream for `songId` at `quality`.
 *
 * One probe request tells us which rungs the account can reach; the plan then
 * walks from the requested rung outward, so the result is always playable when
 * the song is playable at all, and `delivered` says which rung that was.
 */
export async function resolvePlayback(
  songId: string,
  quality: AudioQuality = DEFAULT_AUDIO_QUALITY,
): Promise<QQMusicPlayback | null> {
  if (!/^[0-9A-Za-z]+$/.test(songId))
    return null
  const requested = normalizeAudioQuality(quality) ?? DEFAULT_AUDIO_QUALITY
  const api = client()

  const song = await api.getSongInfo(songId).catch(() => null)
  const options = await api.getPlayOptions(songId, song?.mediaMid ?? undefined).catch(() => [])

  const playable = new Set<AudioQuality>()
  for (const option of options) {
    if (option.url)
      playable.add(QUALITY_SPEC[option.quality].quality)
  }
  if (playable.size === 0)
    return null

  // Best first, which is how the snapshot badge and a settings screen read it.
  const available = audioQualities.filter(rung => playable.has(rung)).reverse()
  const plan = planAudioQuality(requested, [...playable])

  for (const rung of plan) {
    const native: QQMusicPlayQuality = QUALITY_OF[rung]
    const option = options.find(entry => entry.quality === native)
    if (!option?.url)
      continue
    const spec = QUALITY_SPEC[native]
    return {
      url: option.url,
      requested,
      delivered: rung,
      bitrateKbps: spec.bitrateKbps,
      format: spec.format,
      available,
      artwork: artworkFor(song),
    }
  }
  return null
}

function artworkFor(song: QQMusicSong | null): string | null {
  return albumCover(song?.album?.mid)
}

/** Levels a song is known to reach, for a settings screen that wants to offer only those. */
export async function availableQualities(songId: string): Promise<AudioQuality[]> {
  if (!/^[0-9A-Za-z]+$/.test(songId))
    return []
  const options = await client().getPlayOptions(songId).catch(() => [])
  const playable = new Set<AudioQuality>()
  for (const option of options) {
    if (option.url)
      playable.add(QUALITY_SPEC[option.quality].quality)
  }
  return audioQualities.filter(rung => playable.has(rung)).reverse()
}
