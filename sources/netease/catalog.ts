import type { Album, ArtistHit, ArtistRef, MvHit, PageQuery, PlaylistHit, SearchHit, SearchType, Song } from '../../packages/providers/src/music/model'
import { record, records, type Payload } from './http'

import { netease } from './manifest'

export const NETEASE = netease.id

export function text(value: unknown): string | null {
  return typeof value === 'string' ? value.trim() || null : null
}

export function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

export function idOf(value: unknown): string {
  const id = count(value)
  return id === null ? text(value) ?? '' : String(id)
}

export function songId(id: string): number {
  if (!/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id)))
    throw new Error('Invalid NetEase Music id')
  return Number(id)
}

export function cdnUrl(value: unknown): string | null {
  const address = text(value)
  if (!address)
    return null
  const url = URL.parse(address.startsWith('//') ? `https:${address}` : address)
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password)
    return null
  if (!url.hostname.endsWith('.music.126.net') && !url.hostname.endsWith('.music.163.com'))
    return null
  url.protocol = 'https:'
  return url.href
}

export function pagination(query?: PageQuery) {
  const page = Math.max(1, Math.min(count(query?.page) ?? 1, 100_000))
  const limit = Math.max(1, Math.min(count(query?.limit) ?? 30, 100))
  return { page, limit, offset: (page - 1) * limit }
}

function artistRef(row: Payload): ArtistRef {
  return { provider: NETEASE, id: idOf(row.id), name: text(row.name) ?? '' }
}

function artistRefs(value: unknown): ArtistRef[] {
  return records(value).map(artistRef).filter(row => row.id && row.name)
}

function seconds(value: unknown): number | null {
  const ms = count(value)
  return ms === null ? null : ms / 1000
}

export function mapSong(row: Payload): Song {
  const album = record(row.al ?? row.album)
  const albumId = idOf(album.id)
  return {
    provider: NETEASE,
    id: idOf(row.id),
    name: text(row.name) ?? '',
    artists: artistRefs(row.ar ?? row.artists),
    album: albumId ? { provider: NETEASE, id: albumId, name: text(album.name) ?? '', cover: cdnUrl(album.picUrl) } : null,
    duration: seconds(row.dt ?? row.duration),
    membership: row.fee === 1 ? 'vip' : 'free',
    highlight: null,
  }
}

export function songs(value: unknown): Song[] {
  return records(value).map(mapSong).filter(song => song.id && song.name)
}

function artistHit(row: Payload): ArtistHit {
  return {
    ...artistRef(row),
    avatar: cdnUrl(row.picUrl ?? row.img1v1Url),
    songCount: count(row.musicSize),
    albumCount: count(row.albumSize),
  }
}

export function mapAlbum(row: Payload): Album {
  const publishTime = count(row.publishTime)
  const date = publishTime ? new Date(publishTime) : null
  return {
    provider: NETEASE,
    id: idOf(row.id),
    name: text(row.name) ?? '',
    cover: cdnUrl(row.picUrl),
    artists: artistRefs(row.artists ?? [row.artist]),
    songCount: count(row.size),
    description: text(row.description),
    releaseDate: date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null,
  }
}

export function mapPlaylist(row: Payload): PlaylistHit {
  return {
    provider: NETEASE,
    id: idOf(row.id),
    name: text(row.name) ?? '',
    cover: cdnUrl(row.coverImgUrl),
    owner: text(record(row.creator).nickname),
    songCount: count(row.trackCount),
    playCount: count(row.playCount),
  }
}

function mapMv(row: Payload): MvHit {
  return {
    provider: NETEASE,
    id: idOf(row.id) || null,
    name: text(row.name) ?? '',
    cover: cdnUrl(row.cover),
    duration: seconds(row.duration),
    artists: artistRefs(row.artists),
  }
}

export const SEARCH_FIELDS = {
  song: { code: 1, rows: 'songs', total: 'songCount' },
  artist: { code: 100, rows: 'artists', total: 'artistCount' },
  album: { code: 10, rows: 'albums', total: 'albumCount' },
  playlist: { code: 1000, rows: 'playlists', total: 'playlistCount' },
  mv: { code: 1004, rows: 'mvs', total: 'mvCount' },
} as const

export function searchHit(type: SearchType, row: Payload): SearchHit | null {
  if (!idOf(row.id) || !text(row.name))
    return null
  switch (type) {
    case 'song': return { provider: NETEASE, type, song: mapSong(row) }
    case 'artist': return { provider: NETEASE, type, artist: artistHit(row) }
    case 'album': return { provider: NETEASE, type, album: mapAlbum(row) }
    case 'playlist': return { provider: NETEASE, type, playlist: mapPlaylist(row) }
    case 'mv': return { provider: NETEASE, type, mv: mapMv(row) }
  }
}
