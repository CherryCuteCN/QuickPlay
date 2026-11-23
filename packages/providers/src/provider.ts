/**
 * Provider descriptor shown in settings.
 *
 * Catalog calls (search, playlist, song, artist, lyric, playback) go through
 * `createMusicApi`. The provider id on that call selects the implementation.
 * Login and other session work stay on that provider's own client, which the
 * host passes in when opening the API.
 */
export interface Provider {
  readonly id: string
  /** Human-readable display name. */
  readonly name: string
  /** Optional short description shown in the settings UI. */
  readonly description?: string
}
