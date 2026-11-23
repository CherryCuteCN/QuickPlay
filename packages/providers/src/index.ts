export type { Provider } from './provider'
export { providers } from './catalog'
export { createMusicApi, MusicApiError, providerIds, requiresMembership } from './music'
export type {
  AlbumHit,
  AlbumRef,
  Artist,
  ArtistHit,
  ArtistRef,
  ArtistSongOrder,
  ArtistSongsQuery,
  Lyric,
  LyricLine,
  Membership,
  MusicApi,
  MusicApiSources,
  MusicRequest,
  MusicResult,
  MusicResultMap,
  MusicSource,
  MvHit,
  PageQuery,
  PlayQuality,
  Playback,
  Playlist,
  PlaylistHit,
  ProviderId,
  SearchHit,
  SearchQuery,
  SearchResult,
  SearchType,
  Song,
  SongPage,
  Suggestions,
} from './music'

export * from './qqmusic'
