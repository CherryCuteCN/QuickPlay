import { cgi, type QQRequestContext } from '../http'
import type { QQMusicSinger } from '../types'
import { asArray, asNumber, asObject, asString, type Json } from '../util'
import { normalizeCatalogSongPage, normalizeSinger } from './normalize'
import { hasCatalogPageAfter, resolvePage, type PageOptions } from './options'

export interface QQMusicCatalogAlbum {
  mid: string
  name: string
  pictureMid: string | null
  singers: QQMusicSinger[]
  songCount: number | null
  description: string | null
  releaseDate: string | null
}

function normalizeAlbum(record: Json, singers: QQMusicSinger[]): QQMusicCatalogAlbum | null {
  const mid = asString(record.albumMid)
  const name = asString(record.albumName)
  if (!mid || !name)
    return null
  return {
    mid,
    name,
    pictureMid: asString(record.pmid),
    singers,
    songCount: asNumber(record.totalNum),
    description: asString(record.desc),
    releaseDate: asString(record.publishDate),
  }
}

export async function getSingerAlbums(ctx: QQRequestContext, singerMid: string, options: PageOptions = {}) {
  const { page, limit } = resolvePage(options, 30)
  const begin = (page - 1) * limit
  const data = asObject(await cgi(ctx, {
    module: 'music.musichallAlbum.AlbumListServer',
    method: 'GetAlbumList',
    param: { singerMid, begin, num: limit, sort: 5, songNumTag: 1 },
  }))
  const entries = asArray(data.albumList)
  const total = asNumber(data.total)
  return {
    total: total ?? 0,
    albums: entries.flatMap((entry) => {
      const record = asObject(entry)
      const name = asString(record.singerName)
      const album = normalizeAlbum(record, name ? [{ mid: singerMid, name }] : [])
      return album ? [album] : []
    }),
    hasMore: hasCatalogPageAfter(begin, limit, entries.length, total),
  }
}

export async function getAlbumDetail(ctx: QQRequestContext, albumMid: string): Promise<QQMusicCatalogAlbum> {
  const data = asObject(await cgi(ctx, {
    module: 'music.musichallAlbum.AlbumInfoServer',
    method: 'GetAlbumDetail',
    param: { albumMid },
  }))
  const singers = asArray(asObject(data.singer).singerList)
    .map(normalizeSinger)
    .filter((singer): singer is QQMusicSinger => singer !== null)
  const album = normalizeAlbum(asObject(data.basicInfo), singers)
  if (!album)
    throw new Error('QQ Music returned no album details')
  return album
}

export async function getAlbumSongs(ctx: QQRequestContext, albumMid: string, options: PageOptions = {}) {
  const { page, limit } = resolvePage(options, 30)
  const begin = (page - 1) * limit
  const data = asObject(await cgi(ctx, {
    module: 'music.musichallAlbum.AlbumSongList',
    method: 'GetAlbumSongList',
    param: { albumMid, begin, num: limit, order: 2 },
  }))
  return normalizeCatalogSongPage(data, begin, limit)
}
