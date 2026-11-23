/**
 * Provider-neutral catalog models.
 *
 * Every entity carries `provider` so a song, playlist, or artist id is only
 * meaningful together with the source that issued it.
 */

import type { Membership } from './membership'
import type { AudioQuality } from './quality'

export const providerIds = ['qqmusic'] as const

export type ProviderId = (typeof providerIds)[number]

export interface PageQuery {
  page?: number
  limit?: number
}

export type SearchType = 'song' | 'artist' | 'album' | 'playlist' | 'mv'

/**
 * Shared quality ladder, re-exported under its historical name.
 *
 * Every provider maps this onto its own file formats and tier names; the
 * vocabulary and the alias table live in `./quality`.
 */
export type PlayQuality = AudioQuality

export type ArtistSongOrder = 'hot' | 'latest'

export interface ArtistRef {
  provider: ProviderId
  id: string
  name: string
}

export interface AlbumRef {
  provider: ProviderId
  id: string
  name: string
}

export interface Song {
  provider: ProviderId
  id: string
  name: string
  artists: ArtistRef[]
  album: AlbumRef | null
  /** Duration in seconds, when the provider reports one. */
  duration: number | null
  /** Paid membership required to play. The same meaning for every provider. */
  membership: Membership
}

export interface LyricLine {
  /** Start time in seconds. */
  time: number
  text: string
  translation: string | null
}

export interface Lyric {
  provider: ProviderId
  songId: string
  lines: LyricLine[]
}

export interface Playlist {
  provider: ProviderId
  id: string
  name: string
  cover: string | null
  owner: string | null
  songCount: number | null
  songs: Song[]
  total: number
  hasMore: boolean
}

export interface Artist {
  provider: ProviderId
  id: string
  name: string | null
  avatar: string | null
  introduction: string | null
}

export interface SongPage {
  provider: ProviderId
  total: number
  songs: Song[]
}

export interface ArtistHit {
  provider: ProviderId
  id: string
  name: string
  avatar: string | null
  songCount: number | null
  albumCount: number | null
}

export interface AlbumHit {
  provider: ProviderId
  id: string
  name: string
  cover: string | null
  artists: ArtistRef[]
  songCount: number | null
}

export interface PlaylistHit {
  provider: ProviderId
  id: string
  name: string
  cover: string | null
  owner: string | null
  songCount: number | null
  playCount: number | null
}

export interface MvHit {
  provider: ProviderId
  id: string | null
  name: string
  cover: string | null
  duration: number | null
  artists: ArtistRef[]
}

export type SearchHit =
  | { provider: ProviderId, type: 'song', song: Song }
  | { provider: ProviderId, type: 'artist', artist: ArtistHit }
  | { provider: ProviderId, type: 'album', album: AlbumHit }
  | { provider: ProviderId, type: 'playlist', playlist: PlaylistHit }
  | { provider: ProviderId, type: 'mv', mv: MvHit }

export interface SearchQuery extends PageQuery {
  keyword: string
  type?: SearchType
}

export interface SearchResult {
  provider: ProviderId
  type: SearchType
  keyword: string
  page: number
  limit: number
  total: number
  items: SearchHit[]
}

export interface Suggestions {
  provider: ProviderId
  keyword: string
  songs: string[]
  artists: string[]
}

/**
 * A resolved stream, together with the level actually obtained.
 *
 * `quality` is what the caller asked for; `delivered` is what the provider
 * actually served after its own constraints (no membership, no such master).
 * They differ whenever a request degraded, and the UI should show `delivered`.
 */
export interface Playback {
  provider: ProviderId
  songId: string
  url: string
  quality: AudioQuality
  /** Level of the returned stream. Never better than `quality`. */
  delivered: AudioQuality
  /** Nominal bitrate of the returned stream in kbps, null when unknown. */
  bitrateKbps: number | null
  /** Container the url serves, e.g. `mp3`, `m4a`, `flac`. Null when unknown. */
  format: string | null
  /**
   * Levels this song can actually be served at, best first.
   *
   * Lets a settings screen show what is really available for a track instead of
   * offering a tier the account can never reach.
   */
  available: AudioQuality[]
}

export interface ArtistSongsQuery extends PageQuery {
  order?: ArtistSongOrder
}

/** One catalog operation. `action` selects the capability; the provider is chosen separately. */
export type MusicRequest =
  | ({ action: 'search' } & SearchQuery)
  | { action: 'suggest', keyword: string }
  | { action: 'song', id: string }
  | { action: 'lyric', id: string }
  | ({ action: 'playlist', id: string } & PageQuery)
  | { action: 'artist', id: string }
  | ({ action: 'artistSongs', id: string } & ArtistSongsQuery)
  | { action: 'play', id: string, quality?: PlayQuality }

export interface MusicResultMap {
  search: SearchResult
  suggest: Suggestions
  song: Song | null
  lyric: Lyric
  playlist: Playlist
  artist: Artist
  artistSongs: SongPage
  play: Playback | null
}

export type MusicResult<R extends MusicRequest> = MusicResultMap[R['action']]
