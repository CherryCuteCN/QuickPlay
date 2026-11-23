/**
 * QQ Music playback resolution for the host.
 *
 * The renderer cannot call QQ itself: the page CSP only permits `self`, and the
 * vkey endpoint sends no CORS headers. It also must never hold the credential.
 * So the main process resolves the signed stream url (and the cover the OS media
 * panel needs) and hands back only that.
 *
 * Urls expire, so this resolves again before every retry — it is never cached.
 */

import { QQMusicClient, type QQMusicPlayQuality as UpstreamQuality, type QQMusicSong } from '@quickplay/providers'
import type { QQMusicPlayQuality, QQMusicPlayback } from './contract.js'
import { savedCredential } from './store.js'

const QUALITY: Record<QQMusicPlayQuality, UpstreamQuality> = {
  low: 'm4a',
  standard: '128',
  high: '320',
  lossless: 'flac',
}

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
 * Resolves a stream for `songId`.
 *
 * The quality ladder degrades instead of failing: a lossless request without a
 * paid membership still returns something playable rather than nothing.
 */
export async function resolvePlayback(
  songId: string,
  quality: QQMusicPlayQuality = 'standard',
): Promise<QQMusicPlayback | null> {
  if (!/^[0-9A-Za-z]+$/.test(songId))
    return null
  const api = client()
  for (const attempt of qualityLadder(quality)) {
    const url = await api.getPlayUrl(songId, QUALITY[attempt])
    if (!url)
      continue
    const song = await api.getSongInfo(songId).catch(() => null)
    return { url, quality: attempt, artwork: artworkFor(song) }
  }
  return null
}

function artworkFor(song: QQMusicSong | null): string | null {
  return albumCover(song?.album?.mid)
}

function qualityLadder(requested: QQMusicPlayQuality): QQMusicPlayQuality[] {
  const order: QQMusicPlayQuality[] = ['lossless', 'high', 'standard', 'low']
  const start = order.indexOf(requested)
  return start <= 0 ? order : order.slice(start)
}
