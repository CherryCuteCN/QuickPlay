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

/**
 * `search_type` of `music.search.SearchCgiService.DoSearchForQQMusicDesktop`.
 *
 * One tab per value, and the answer carries only that tab. Note that the
 * numbering is not the classic `client_search_cp` `t` parameter (which put
 * albums before singers) — the retired fcgi endpoint's values do not apply here.
 */
export const SEARCH_TYPE_PARAMS: Record<QQMusicSearchType, number> = {
  song: 0,
  singer: 1,
  album: 2,
  playlist: 3,
  mv: 4,
}
