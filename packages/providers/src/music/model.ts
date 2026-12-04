/**
 * Provider-neutral catalog models.
 *
 * Every entity carries `provider` so a song, playlist, or artist id is only
 * meaningful together with the source that issued it.
 */

import type { AccountStatus } from './account'
import type { Membership } from './membership'
import type { HighlightPoint } from './highlight'
import type { AudioQuality, QualityOffer, QualityRequest, QualityShortfall } from './quality'
import type { LyricLine, LyricSheet, LyricWord } from './lyric'

export const providerIds = ['qqmusic', 'netease'] as const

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
export type PlayQuality = QualityRequest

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
  cover?: string | null
}

export interface Song {
  provider: ProviderId
  id: string
  name: string
  artists: ArtistRef[]
  album: AlbumRef | null
  /** Duration in seconds, when the provider reports one. */
  duration: number | null
  /** Plan required to play at all. `free` when anyone can stream it. */
  membership: Membership
  /**
   * Where the chorus starts, when the provider's song payload already carries it.
   *
   * This is here so a list can mark the hook without one request per row, and
   * it is null-able on purpose: providers are not required to ship it inline,
   * and {@link Highlight} via the `highlight` action is the call that always
   * answers (by falling back to the lyric track).
   */
  highlight: HighlightPoint | null
}

/**
 * The catalog's lyric answer.
 *
 * The lines are the neutral `LyricLine` the shared reader produces — the same
 * type a provider's own sheet uses — so nothing has to be reshaped between the
 * catalog call and the view.
 */
export interface Lyric {
  provider: ProviderId
  songId: string
  lines: LyricLine[]
}

export type { LyricLine, LyricSheet, LyricWord }

/**
 * The hook point of one song — where the chorus starts.
 *
 * `highlight` is null when the provider has neither a declared position nor
 * lyrics to derive one from. That is a real answer, not an error: a seek bar
 * simply draws no marker.
 */
export interface Highlight {
  provider: ProviderId
  songId: string
  highlight: HighlightPoint | null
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
  hasMore: boolean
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

export interface Album extends AlbumHit {
  description: string | null
  releaseDate: string | null
}

export interface AlbumPage {
  provider: ProviderId
  total: number
  albums: Album[]
  hasMore: boolean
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
 * The quality menu for one song, as the platform itself describes it.
 *
 * This is the answer to "what can this track be served at": every tier the
 * platform ships, whether this particular master carries it, and whether the
 * signed-in account may stream it. A picker renders `offers`; the flags say
 * which rows are a greyed-out lock with a plan badge rather than a choice.
 */
export interface QualityOffers {
  provider: ProviderId
  songId: string
  /** Every platform tier, best first. */
  offers: QualityOffer[]
  /** Plan required to play the track at all. `free` when anyone can. */
  membership: Membership
  /** Best rung the account can stream right now, null when nothing is playable. */
  best: AudioQuality | null
  /**
   * Plan the signed-in account holds, `free` when signed out.
   *
   * Reported alongside the menu because the two answer different questions: the
   * per-tier `reachable` flag says what the platform actually signed, while this
   * says which badge to paint when a tier is refused (a refused row names the
   * plan it wants).
   */
  accountMembership: Membership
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
  /**
   * What the caller asked for: a fixed rung, or `auto` for the track's ceiling.
   *
   * Echoed verbatim, so a caller reading `quality === 'auto'` knows it never
   * asked for a specific tier. The rung it resolved to is the engine's target.
   */
  quality: PlayQuality
  /**
   * The rung the request resolved to.
   *
   * `auto` has no rung of its own, so this is where the platform ceiling lands —
   * the value a "you asked for X, this song tops out at Y" message must name.
   */
  target: AudioQuality
  /** Level of the returned stream. Never better than {@link target}. */
  delivered: AudioQuality
  /**
   * Why `delivered` is below the resolved request, or null when nothing was lost.
   *
   * `account` is fixable by subscribing; `library` is the ordinary "this song
   * has no such master"; `mix` means a different mix was served. An `auto`
   * request never reports one.
   */
  shortfall: QualityShortfall | null
  /**
   * Platform tier id of the returned stream, e.g. `hires`.
   *
   * The rung alone cannot identify a picker row when a platform ships several
   * masters on it, so this says exactly which tier was served.
   */
  deliveredTierId: string | null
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
  /**
   * The full tier menu this stream was chosen from, best first.
   *
   * Carries the platform's own tier names and the plan each one needs, so a
   * quality control can label the current stream ("SQ 无损", "需要豪华绿钻")
   * without a second request.
   */
  tiers: QualityOffer[]
}

export interface ArtistSongsQuery extends PageQuery {
  order?: ArtistSongOrder
}

/**
 * The three shelves a listener's own library is read as.
 *
 * Every platform ships these in some form, and the shelf is the only thing a
 * caller has to name: which endpoint answers it is the provider's business.
 */
export const librarySections = ['recent', 'liked', 'playlists'] as const

export type LibrarySection = (typeof librarySections)[number]

export function isLibrarySection(value: unknown): value is LibrarySection {
  return typeof value === 'string' && (librarySections as readonly string[]).includes(value)
}

/**
 * One playlist in the listener's own library.
 *
 * Deliberately not a `Playlist`: a shelf row has no songs yet, and asking for
 * them per row would turn one page of the list into N requests. `songs` is what
 * `playlist(id)` answers when a row is opened.
 *
 * `system` marks the platform's own auto-maintained shelves (its "Liked" and
 * "Recently played" collections) so a view can give them their own glyph
 * instead of painting them as ordinary user playlists.
 */
export interface LibraryPlaylist {
  provider: ProviderId
  id: string
  name: string
  cover: string | null
  owner: string | null
  songCount: number | null
  /** `liked` / `recent` for the platform's own shelves, null for a user playlist. */
  system: 'liked' | 'recent' | null
}

export interface LibraryQuery extends PageQuery {
  section: LibrarySection
}

/**
 * One answer from a listener's library.
 *
 * `songs` and `playlists` are never both populated: the request named a single
 * section, and only the matching list is filled. Keeping one result shape (over
 * a union of two page types) means the renderer's cache and paging state do not
 * have to branch per section.
 *
 * `signedIn` is a real answer, not an error: a platform that needs a session
 * answers with an empty shelf and this flag, which is how the view tells "no
 * songs yet" apart from "sign in to see this".
 */
export interface LibraryPage {
  provider: ProviderId
  section: LibrarySection
  songs: Song[]
  playlists: LibraryPlaylist[]
  total: number
  hasMore: boolean
  signedIn: boolean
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
  | ({ action: 'artistAlbums', id: string } & PageQuery)
  | { action: 'album', id: string }
  | ({ action: 'albumSongs', id: string } & PageQuery)
  | { action: 'highlight', id: string }
  | { action: 'qualities', id: string }
  | { action: 'play', id: string, quality?: PlayQuality }
  /**
   * The signed-in account's plan, its end date, and whether it renews.
   *
   * Separate from `qualities` because it answers about the *account*, not about
   * one track: the settings page asks it once, while a quality menu is per song.
   */
  | { action: 'account' }
  /**
   * A shelf of the signed-in listener's own library.
   *
   * One action for all three shelves rather than one per shelf, so a view that
   * flips between "recent" and "liked" changes a field instead of growing a
   * branch per platform per shelf.
   */
  | ({ action: 'library' } & LibraryQuery)

export interface MusicResultMap {
  search: SearchResult
  suggest: Suggestions
  song: Song | null
  lyric: Lyric
  playlist: Playlist
  artist: Artist
  artistSongs: SongPage
  artistAlbums: AlbumPage
  album: Album
  albumSongs: SongPage
  highlight: Highlight
  qualities: QualityOffers
  play: Playback | null
  account: AccountStatus
  library: LibraryPage
}

export type MusicResult<R extends MusicRequest> = MusicResultMap[R['action']]
