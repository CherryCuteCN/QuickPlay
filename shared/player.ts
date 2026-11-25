// Shared by the search palette, the player capsule, and the Electron main
// process. No DOM, Node, or Electron imports: both typechecks have to accept it.

/**
 * What a window hands to the player capsule.
 *
 * The capsule is its own renderer, so it cannot read the search result it was
 * opened from. This is the only thing that crosses: catalog identity, plus the
 * copy to paint while the stream is still resolving.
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
}

const ID_PATTERN = /^[0-9A-Za-z]+$/
const TEXT_LIMIT = 256
const PROVIDER_LIMIT = 32

function text(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, TEXT_LIMIT) : ''
}

/** Structural check for a payload arriving over IPC from another renderer. */
export function isPlayPayload(value: unknown): value is PlayPayload {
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
  return true
}
