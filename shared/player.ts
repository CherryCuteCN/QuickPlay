// Shared by the search palette, the player capsule, and the Electron main
// process. No DOM, Node, or Electron imports: both typechecks have to accept it.

import type { Membership } from './membership'

/**
 * What a window hands to the player capsule.
 *
 * The capsule is its own renderer, so it cannot read the search result it was
 * opened from. This is the only thing that crosses: catalog identity, plus the
 * copy to paint while the stream is still resolving.
 *
 * `membership` is optional and never used by the capsule — it exists so the
 * host's play journal can keep the plan badge on a "recently played" row, which
 * is read back later without the catalog hit that originally carried it.
 */
export interface PlayPayload {
  /** Provider id the song belongs to, e.g. `qqmusic`. */
  provider: string
  /** Provider song id — the mid for QQ Music. */
  id: string
  name: string
  /** Joined artist names, empty when unknown. */
  artist: string
  /** Album name, empty when unknown. */
  album: string
  /** Duration in seconds, null when the provider did not report one. */
  duration: number | null
  /** Absolute cover url, null when the provider has none. */
  artwork: string | null
  /** Plan required to play, when the caller knows it. */
  membership?: Membership
  /**
   * The rows the pick was made from, in display order, including this one.
   *
   * A mode ("loop the queue", "shuffle") describes what happens *after* a song,
   * so it only means anything when the song arrived as part of a list. Every
   * play surface has such a list — the search results, the shelf, a playlist —
   * and dropping it here is what used to collapse the queue to a single track
   * and make all four modes behave like "repeat one".
   *
   * Absent when the caller genuinely has no context (a bare hand-off), which
   * leaves the queue at one entry.
   */
  queue?: PlayPayload[]
  /** Where this track sits in `queue`. Required when `queue` is present. */
  index?: number
}

const ID_PATTERN = /^[0-9A-Za-z]+$/
const TEXT_LIMIT = 256
const PROVIDER_LIMIT = 32
/**
 * Longest list a pick may carry.
 *
 * The catalog pages 50 rows at a time and a listener can page in a few hundred,
 * so this is a bound against a hostile payload rather than a product limit.
 */
export const QUEUE_LIMIT = 500

function text(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, TEXT_LIMIT) : ''
}

/** The fields one song row has to carry, shared by a pick and its list. */
function isSongRow(value: unknown): boolean {
  if (!value || typeof value !== 'object')
    return false
  const body = value as Record<string, unknown>
  if (typeof body.provider !== 'string' || body.provider.length === 0 || body.provider.length > PROVIDER_LIMIT)
    return false
  if (typeof body.id !== 'string' || !ID_PATTERN.test(body.id))
    return false
  if (text(body.name).trim().length === 0)
    return false
  if (typeof body.artist !== 'string' || typeof body.album !== 'string')
    return false
  if (body.duration !== null && (typeof body.duration !== 'number' || !Number.isFinite(body.duration) || body.duration < 0))
    return false
  if (body.artwork !== null && typeof body.artwork !== 'string')
    return false
  if (body.membership !== undefined && body.membership !== 'free' && body.membership !== 'vip' && body.membership !== 'svip')
    return false
  return true
}

/**
 * Structural check for a payload arriving over IPC from another renderer.
 *
 * A list-carrying pick is checked one row at a time: the list is what decides
 * whether the play mode can act at all, so a single malformed row has to fail
 * the whole payload instead of quietly shrinking the queue.
 */
export function isPlayPayload(value: unknown): value is PlayPayload {
  if (!isSongRow(value))
    return false
  const body = value as Record<string, unknown>
  if (body.queue === undefined)
    return body.index === undefined
  if (!Array.isArray(body.queue) || body.queue.length === 0 || body.queue.length > QUEUE_LIMIT)
    return false
  if (typeof body.index !== 'number' || !Number.isInteger(body.index))
    return false
  if (body.index < 0 || body.index >= body.queue.length)
    return false
  return body.queue.every(row => isSongRow(row))
}
