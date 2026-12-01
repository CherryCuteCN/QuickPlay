/**
 * Lyric sheets for whichever provider the player is on.
 *
 * The overlay is its own renderer and knows only what the playback clock says —
 * a provider id and a song id. It must not have to grow a branch per platform,
 * so the lookup is dispatched here by provider id and every platform registers
 * the same way. A provider with no lyric capability is simply absent from the
 * registry, which the caller reads as "no words".
 */

import type { LyricSheet } from '@quickplay/providers'

/** One provider's lyric lookup. Returns null when the request failed. */
export type LyricResolver = (songId: string) => Promise<LyricSheet | null>

const resolvers = new Map<string, LyricResolver>()

/**
 * Registers one provider's lyric lookup.
 *
 * Called by the provider's own install function, so adding a platform is one
 * registry line in its module rather than an edit to the overlay.
 */
export function registerLyricProvider(provider: string, resolve: LyricResolver): void {
  resolvers.set(provider, resolve)
}

/**
 * The sheet for one song, or null when nothing could answer.
 *
 * Null is the only failure the overlay can act on: it means "the lookup broke",
 * while a sheet with no lines means "this track has no words". The two draw
 * differently, so they are kept distinct here.
 */
export async function resolveLyricSheet(provider: string, songId: string): Promise<LyricSheet | null> {
  const resolve = resolvers.get(provider)
  if (!resolve)
    return null
  return resolve(songId)
}

/** Providers that can currently answer a lyric lookup. */
export function lyricProviders(): string[] {
  return [...resolvers.keys()]
}
