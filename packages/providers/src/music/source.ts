/**
 * Capability surface every music provider implements.
 *
 * The public entry is `MusicApi.call`. A source is the per-provider adapter
 * behind that call; it does not choose the provider itself.
 */

import type { AccountStatus } from './account'
import type {
  Album,
  AlbumPage,
  Artist,
  ArtistSongsQuery,
  Highlight,
  LibraryPage,
  LibraryQuery,
  Lyric,
  PageQuery,
  PlayQuality,
  Playback,
  Playlist,
  ProviderId,
  QualityOffers,
  SearchQuery,
  SearchResult,
  Song,
  SongPage,
  Suggestions,
} from './model'

export interface MusicSource {
  readonly provider: ProviderId
  search(query: SearchQuery): Promise<SearchResult>
  suggest(keyword: string): Promise<Suggestions>
  song(id: string): Promise<Song | null>
  lyric(id: string): Promise<Lyric>
  playlist(id: string, page?: PageQuery): Promise<Playlist>
  artist(id: string): Promise<Artist>
  artistSongs(id: string, query?: ArtistSongsQuery): Promise<SongPage>
  artistAlbums(id: string, page?: PageQuery): Promise<AlbumPage>
  album(id: string): Promise<Album>
  albumSongs(id: string, page?: PageQuery): Promise<SongPage>
  /**
   * The hook point of one song, where its chorus starts.
   *
   * Every provider answers this from whatever it has — a declared excerpt, timed
   * lyrics, or neither (null) — so a progress bar can mark it without knowing
   * which platform it is looking at.
   */
  highlight(id: string): Promise<Highlight>
  /** The platform's quality menu for one song, plans included. */
  qualities(id: string): Promise<QualityOffers>
  play(id: string, quality?: PlayQuality): Promise<Playback | null>
  /**
   * One shelf of the signed-in listener's own library.
   *
   * `null` means this platform cannot answer that shelf at all — which is how
   * the host knows to fall back to its own play journal instead of showing an
   * empty list that pretends the listener never played anything.
   */
  library(query: LibraryQuery): Promise<LibraryPage | null>
  /**
   * The signed-in account's plan, end date, and renewal state.
   *
   * Every provider answers this — signed out is `free` with both optional facts
   * `null` — so a settings screen can render one account row without knowing
   * which platform it is talking to.
   */
  account(): Promise<AccountStatus>
}
