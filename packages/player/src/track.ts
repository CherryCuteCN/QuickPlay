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
  /** Duration in seconds, null when the provider did not report one. */
  readonly duration: number | null
}

/** Builds a track from a catalog song and an already resolved media url. */
export function toTrack(song: TrackSource, url: string): PlayerTrack {
  return {
    id: song.id,
    provider: song.provider,
    name: song.name,
    artist: song.artists.map(artist => artist.name).join(', '),
    duration: song.duration,
    url,
  }
}
