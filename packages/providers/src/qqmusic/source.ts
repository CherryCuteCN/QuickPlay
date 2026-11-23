/**
 * QQ Music adapter for the shared catalog call surface.
 */

import type {
  AlbumHit,
  AlbumRef,
  Artist,
  ArtistHit,
  ArtistRef,
  ArtistSongsQuery,
  Lyric,
  MvHit,
  PageQuery,
  Playback,
  Playlist,
  PlaylistHit,
  SearchHit,
  SearchQuery,
  SearchResult,
  SearchType,
  Song,
  SongPage,
  Suggestions,
} from '../music/model'
import { audioQualities, DEFAULT_AUDIO_QUALITY, planAudioQuality, type AudioQuality } from '../music/quality'
import type { MusicSource } from '../music/source'
import { QUALITY_OF, QUALITY_SPEC } from './types'
import type { QQMusicClient } from './client'
import type {
  QQMusicAlbumHit,
  QQMusicLyric,
  QQMusicMvHit,
  QQMusicPlaylistDetail,
  QQMusicPlaylistHit,
  QQMusicSearchResult,
  QQMusicSearchType,
  QQMusicSinger,
  QQMusicSingerDetail,
  QQMusicSingerHit,
  QQMusicSong,
} from './types'

const PROVIDER = 'qqmusic' as const

export function createQQMusicSource(client: QQMusicClient): MusicSource {
  return {
    provider: PROVIDER,
    search: query => search(client, query),
    suggest: keyword => suggest(client, keyword),
    song: id => song(client, id),
    lyric: id => lyric(client, id),
    playlist: (id, page) => playlist(client, id, page),
    artist: id => artist(client, id),
    artistSongs: (id, query) => artistSongs(client, id, query),
    play: (id, quality) => play(client, id, quality),
  }
}

async function search(client: QQMusicClient, query: SearchQuery): Promise<SearchResult> {
  const type = query.type ?? 'song'
  const result = await client.search(query.keyword, toQQSearchType(type), pageOf(query))
  return {
    provider: PROVIDER,
    type,
    keyword: result.keyword,
    page: result.page,
    limit: result.limit,
    total: result.total,
    items: result.items.flatMap((item) => {
      const hit = mapSearchHit(item)
      return hit ? [hit] : []
    }),
  }
}

async function suggest(client: QQMusicClient, keyword: string): Promise<Suggestions> {
  const result = await client.suggest(keyword)
  return {
    provider: PROVIDER,
    keyword,
    songs: result.songs,
    artists: result.singers,
  }
}

async function song(client: QQMusicClient, id: string): Promise<Song | null> {
  const found = await client.getSongInfo(id)
  return found ? mapSong(found) : null
}

async function lyric(client: QQMusicClient, id: string): Promise<Lyric> {
  return mapLyric(id, await client.getLyric(id))
}

async function playlist(client: QQMusicClient, id: string, page?: PageQuery): Promise<Playlist> {
  return mapPlaylist(await client.getPlaylistDetail(id, pageOf(page)))
}

async function artist(client: QQMusicClient, id: string): Promise<Artist> {
  return mapArtist(await client.getSingerInfo(id))
}

async function artistSongs(client: QQMusicClient, id: string, query?: ArtistSongsQuery): Promise<SongPage> {
  const result = await client.getSingerSongs(id, { ...pageOf(query), order: query?.order })
  return {
    provider: PROVIDER,
    total: result.total,
    songs: result.songs.map(mapSong),
  }
}

async function play(client: QQMusicClient, id: string, quality: AudioQuality = DEFAULT_AUDIO_QUALITY): Promise<Playback | null> {
  const song = await client.getSongInfo(id).catch(() => null)
  const options = await client.getPlayOptions(id, song?.mediaMid ?? undefined)
  const playable = new Set(
    options.filter(option => option.url !== null).map(option => QUALITY_SPEC[option.quality].quality),
  )
  if (playable.size === 0) return null

  // Walk the ladder from the requested rung outward: a free account asking for
  // lossless lands on high/standard, a low request on a lossless-only master
  // still gets audio, and the answer reports what was actually served.
  const available = (audioQualities as readonly AudioQuality[]).filter(rung => playable.has(rung))
  const plan = planAudioQuality(quality, available)
  for (const rung of plan) {
    const native = QUALITY_OF[rung]
    const option = options.find(entry => entry.quality === native)
    if (!option?.url) continue
    const spec = QUALITY_SPEC[native]
    return {
      provider: PROVIDER,
      songId: id,
      url: option.url,
      quality,
      delivered: rung,
      bitrateKbps: spec.bitrateKbps,
      format: spec.format,
      // Best first, which is the order the probe returned.
      available: available.slice().reverse(),
    }
  }
  return null
}

function pageOf(query: PageQuery | undefined): { page?: number, limit?: number } {
  return { page: query?.page, limit: query?.limit }
}

function toQQSearchType(type: SearchType): QQMusicSearchType {
  return type === 'artist' ? 'singer' : type
}

function mapSong(song: QQMusicSong): Song {
  return {
    provider: PROVIDER,
    id: song.mid,
    name: song.name,
    artists: song.singers.map(mapArtistRef),
    album: song.album ? mapAlbumRef(song.album.mid, song.album.name) : null,
    duration: song.interval,
    membership: song.membership,
  }
}

function mapArtistRef(singer: QQMusicSinger): ArtistRef {
  return { provider: PROVIDER, id: singer.mid, name: singer.name }
}

function mapAlbumRef(id: string, name: string): AlbumRef {
  return { provider: PROVIDER, id, name }
}

function mapLyric(songId: string, lyric: QQMusicLyric): Lyric {
  return {
    provider: PROVIDER,
    songId,
    lines: lyric.lines.map(line => ({
      time: line.time,
      text: line.text,
      translation: line.translation,
    })),
  }
}

function mapPlaylist(detail: QQMusicPlaylistDetail): Playlist {
  return {
    provider: PROVIDER,
    id: String(detail.info.disstid),
    name: detail.info.name,
    cover: detail.info.picUrl,
    owner: detail.info.creatorName,
    songCount: detail.info.songCount,
    songs: detail.songs.map(mapSong),
    total: detail.total,
    hasMore: detail.hasMore,
  }
}

function mapArtist(detail: QQMusicSingerDetail): Artist {
  return {
    provider: PROVIDER,
    id: detail.mid,
    name: detail.name,
    avatar: detail.avatar,
    introduction: detail.introduction,
  }
}

function mapSearchHit(item: QQMusicSearchResult['items'][number]): SearchHit | null {
  switch (item.type) {
    case 'song':
      return item.song ? { provider: PROVIDER, type: 'song', song: mapSong(item.song) } : null
    case 'singer':
      return item.singer ? { provider: PROVIDER, type: 'artist', artist: mapArtistHit(item.singer) } : null
    case 'album':
      return item.album ? { provider: PROVIDER, type: 'album', album: mapAlbumHit(item.album) } : null
    case 'playlist':
      return item.playlist ? { provider: PROVIDER, type: 'playlist', playlist: mapPlaylistHit(item.playlist) } : null
    case 'mv':
      return item.mv ? { provider: PROVIDER, type: 'mv', mv: mapMvHit(item.mv) } : null
    default: {
      const unreachable: never = item.type
      return unreachable
    }
  }
}

function mapArtistHit(singer: QQMusicSingerHit): ArtistHit {
  return {
    provider: PROVIDER,
    id: singer.mid,
    name: singer.name,
    avatar: singer.avatar,
    songCount: singer.songCount,
    albumCount: singer.albumCount,
  }
}

function mapAlbumHit(album: QQMusicAlbumHit): AlbumHit {
  return {
    provider: PROVIDER,
    id: album.mid,
    name: album.name,
    cover: album.cover,
    artists: album.singers.map(mapArtistRef),
    songCount: album.songCount,
  }
}

function mapPlaylistHit(playlist: QQMusicPlaylistHit): PlaylistHit {
  return {
    provider: PROVIDER,
    id: String(playlist.disstid),
    name: playlist.name,
    cover: playlist.picUrl,
    owner: playlist.creatorName,
    songCount: playlist.songCount,
    playCount: playlist.listenCount,
  }
}

function mapMvHit(mv: QQMusicMvHit): MvHit {
  return {
    provider: PROVIDER,
    id: mv.id === null ? null : String(mv.id),
    name: mv.name,
    cover: mv.cover,
    duration: mv.duration,
    artists: mv.singers.map(mapArtistRef),
  }
}
