/**
 * Maps catalog data onto player tracks.
 *
 * `TrackSource` is structurally compatible with the provider-neutral `Song`
 * model, so a renderer can pass a catalog song straight in. The player package
 * stays dependency-free on purpose: it never imports provider code.
 */

import type { PlayerTrack } from './state'

export interface TrackSource {
  readonly provider: string
  readonly id: string
  readonly name: string
  readonly artists: readonly { readonly name: string }[]
  /** Album the song belongs to, when the provider reports one. */
  readonly album?: { readonly name: string } | null
  /** Duration in seconds, null when the provider did not report one. */
  readonly duration: number | null
  /** Cover image url, when the provider reports one. */
  readonly artwork?: string | null
}

/**
 * Keeps only artwork a system surface can fetch on its own.
 *
 * The OS media panel loads artwork outside the renderer, so relative paths and
 * `blob:` urls are useless there; plain `http:` is upgraded to `https:` because
 * both macOS and Windows refuse to fetch insecure artwork.
 */
export function artworkUrl(value: unknown): string | null {
  if (typeof value !== 'string')
    return null
  const trimmed = value.trim()
  const absolute = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed
  if (!/^https?:\/\//i.test(absolute))
    return null
  return absolute.replace(/^http:\/\//i, 'https://')
}

/** Builds a track from a catalog song and an already resolved media url. */
export function toTrack(song: TrackSource, url: string): PlayerTrack {
  return {
    id: song.id,
    provider: song.provider,
    name: song.name,
    artist: song.artists.map(artist => artist.name).join(', '),
    album: song.album?.name ?? '',
    duration: song.duration,
    url,
    artwork: artworkUrl(song.artwork),
  }
}
