/**
 * Normalized data models and shared constants for the QQ Music provider.
 *
 * The upstream responses (musicu.fcg / fcgi endpoints) have loose and
 * sometimes inconsistent shapes, so every public method of the client
 * returns these normalized structures instead.
 */

export interface QQMusicSinger {
  mid: string
  id?: number
  name: string
}

export interface QQMusicAlbum {
  mid: string
  id?: number
  name: string
}

export interface QQMusicSong {
  /** Song mid, the stable identifier used by play/lyric endpoints. */
  mid: string
  /** Numeric song id, when available. */
  id?: number
  name: string
  singers: QQMusicSinger[]
  album: QQMusicAlbum | null
  /** Duration in seconds, when available. */
  interval: number | null
  /** Media mid used to build vkey filenames, when available. */
  mediaMid: string | null
  /** Raw pay flags, useful to detect VIP-only tracks. */
  pay?: Record<string, unknown>
}

export interface QQMusicPlaylistInfo {
  disstid: number
  name: string
  picUrl: string | null
  creatorName: string | null
  songCount: number | null
  updateTime: number | null
}

export interface QQMusicPlaylistDetail {
  info: QQMusicPlaylistInfo
  songs: QQMusicSong[]
  total: number
  hasMore: boolean
}

export interface QQMusicSingerDetail {
  mid: string
  name: string | null
  /** Avatar / portrait image URL. */
  avatar: string | null
  /** Singer introduction text, when available. */
  introduction: string | null
  /** Raw upstream payload for fields not normalized above. */
  raw: unknown
}

export interface QQMusicSingerHit {
  mid: string
  name: string
  avatar: string | null
  songCount: number | null
  albumCount: number | null
}

export interface QQMusicAlbumHit {
  mid: string
  name: string
  cover: string | null
  singers: QQMusicSinger[]
  songCount: number | null
}

export interface QQMusicMvHit {
  id: number | null
  name: string
  cover: string | null
  duration: number | null
  singers: QQMusicSinger[]
}

export interface QQMusicPlaylistHit {
  disstid: number
  name: string
  picUrl: string | null
  creatorName: string | null
  songCount: number | null
  listenCount: number | null
}

export interface QQMusicSearchItem {
  type: QQMusicSearchType
  song?: QQMusicSong
  singer?: QQMusicSingerHit
  album?: QQMusicAlbumHit
  mv?: QQMusicMvHit
  playlist?: QQMusicPlaylistHit
}

export interface QQMusicSearchResult {
  type: QQMusicSearchType
  keyword: string
  page: number
  limit: number
  total: number
  items: QQMusicSearchItem[]
}

export type QQMusicSearchType = 'song' | 'singer' | 'album' | 'playlist' | 'mv'

export type QQMusicPlayQuality = 'm4a' | '128' | '320' | 'flac'

export interface QQMusicPlayInfo {
  songmid: string
  /** Absolute audio stream URL, null when the vkey request failed for the song. */
  url: string | null
  quality: QQMusicPlayQuality
  /** Declared file size in bytes, when available. */
  size: number | null
}

export interface QQMusicLyric {
  /** Base64-encoded (utf-8) lyric body, exactly as returned upstream. */
  lyricBase64: string | null
  /** Translated lyric body (base64), when available. */
  translationBase64: string | null
  lyric: string | null
  translation: string | null
}

/** `t` parameter of the classic `client_search_cp` endpoint. */
export const SEARCH_TYPE_PARAMS: Record<Exclude<QQMusicSearchType, 'playlist'>, number> = {
  song: 0,
  singer: 9,
  album: 8,
  mv: 12,
}

/** Filename prefix + extension per play quality (used by vkey.GetVkeyServer). */
export const QUALITY_FILE_FORMAT: Record<QQMusicPlayQuality, {prefix: string; ext: string}> = {
  m4a: {prefix: 'C400', ext: '.m4a'},
  '128': {prefix: 'M500', ext: '.mp3'},
  '320': {prefix: 'M800', ext: '.mp3'},
  flac: {prefix: 'F000', ext: '.flac'},
}
