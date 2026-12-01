/**
 * Normalized data models for the QQ Music provider.
 *
 * Upstream responses (musicu.fcg / fcgi) are loose, so public client methods
 * return these structures instead of the raw payloads.
 */

export type {QQMusicAlbum, QQMusicLyric, QQMusicLyricLine, QQMusicLyricWord, QQMusicSinger, QQMusicSong} from './song'
export type {QQMusicSingerDetail} from './singer'
export type {QQMusicPlaylistDetail, QQMusicPlaylistInfo} from './playlist'
export type {
  QQMusicAlbumHit,
  QQMusicMvHit,
  QQMusicPlaylistHit,
  QQMusicSearchItem,
  QQMusicSearchResult,
  QQMusicSearchType,
  QQMusicSingerHit,
} from './search'
export {SEARCH_TYPE_PARAMS} from './search'
export type {QQMusicPlayInfo, QQMusicPlayOption, QQMusicPlayQuality, QQMusicQualitySpec} from './play'
export {QUALITY_FILE_FORMAT, QUALITY_OF, QUALITY_ORDER, QUALITY_SPEC, QUALITY_TIERS, declaredSize, tierOf} from './play'
