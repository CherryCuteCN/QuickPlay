import type {QQMusicSinger, QQMusicSong} from './song'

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

export type QQMusicSearchType = 'song' | 'singer' | 'album' | 'playlist' | 'mv'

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

/** `t` parameter of the classic `client_search_cp` endpoint. */
export const SEARCH_TYPE_PARAMS: Record<Exclude<QQMusicSearchType, 'playlist'>, number> = {
  song: 0,
  singer: 9,
  album: 8,
  mv: 12,
}
