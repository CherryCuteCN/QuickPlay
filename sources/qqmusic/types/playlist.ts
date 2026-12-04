import type {QQMusicSong} from './song'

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
