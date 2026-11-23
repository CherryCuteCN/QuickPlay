/**
 * Keyword search and smartbox suggestions.
 *
 * Songs, albums, and MVs use the classic `client_search_cp` fcgi endpoint.
 * That endpoint's singer tab now comes back empty, so singers go through
 * `DoSearchForQQMusicDesktop`. Playlists use `client_music_search_songlist`.
 * None of these need a login session.
 */

import {cgi, fcgiAgent, type QQRequestContext} from '../http'
import {
  SEARCH_TYPE_PARAMS,
  type QQMusicSearchItem,
  type QQMusicSearchResult,
  type QQMusicSearchType,
  type QQMusicSinger,
  type QQMusicSong,
} from '../types'
import {asArray, asNumber, asObject, asString, type Json} from '../util'
import {normalizeSinger, normalizeSong} from './normalize'
import {resolvePage, type PageOptions} from './options'

const REFERER = {headers: {Referer: 'https://y.qq.com/'}}

/** Parse an fcgi response, tolerating jsonp callback wrappers. */
function parseJsonPayload(text: string): Json {
  try {
    return asObject(JSON.parse(text))
  } catch {
    const unwrapped = text.replace(/^[^(]*\(/, '').replace(/\)\s*;?\s*$/, '')
    return asObject(JSON.parse(unwrapped))
  }
}

export async function search(
  ctx: QQRequestContext,
  keyword: string,
  type: QQMusicSearchType = 'song',
  options: PageOptions = {},
): Promise<QQMusicSearchResult> {
  const {page, limit} = resolvePage(options, 30)
  if (type === 'singer')
    return searchSingers(ctx, keyword, page, limit)

  const http = fcgiAgent(ctx)

  let total = 0
  let rawItems: unknown[] = []
  if (type === 'playlist') {
    const response = await http.get(
      'https://c.y.qq.com/soso/fcgi-bin/client_music_search_songlist',
      {
        remoteplace: 'txt.yqq.playlist',
        page_no: page - 1,
        num_per_page: limit,
        query: keyword,
        format: 'json',
      },
      REFERER,
    )
    const payload = parseJsonPayload(await response.text())
    const data = asObject(payload.data)
    total = asNumber(data.display_num) ?? asNumber(data.sum) ?? 0
    rawItems = asArray(data.list)
  } else {
    const response = await http.get(
      'https://c.y.qq.com/soso/fcgi-bin/client_search_cp',
      {
        ct: 24,
        qqmusic_ver: 1298,
        new_json: 0,
        remoteplace: `txt.yqq.${type}`,
        t: SEARCH_TYPE_PARAMS[type],
        aggr: 1,
        cr: 1,
        catZhida: type === 'song' ? 1 : 0,
        lossless: 0,
        flag_qc: 0,
        p: page,
        n: limit,
        w: keyword,
        g_tk: 5381,
        loginUin: 0,
        hostUin: 0,
        format: 'json',
        inCharset: 'utf8',
        outCharset: 'utf-8',
        notice: 0,
        platform: 'yqq.json',
        needNewCode: 0,
      },
      REFERER,
    )
    const payload = parseJsonPayload(await response.text())
    const data = asObject(payload.data)
    const section = asObject(data[type])
    total = asNumber(section.totalnum) ?? 0
    rawItems = asArray(section.list)
  }

  const items = rawItems
    .map((entry) => normalizeSearchHit(type, entry))
    .filter((item): item is QQMusicSearchItem => item !== null)
  return {type, keyword, page, limit, total, items}
}

/**
 * Singer keyword search.
 *
 * `client_search_cp` with `t=9` answers `totalnum: 0` now. The desktop search
 * module still returns singers when the request looks like the mobile web
 * client (`ct: 23`, `platform: h5`). `search_type` 1 is the singer tab.
 */
async function searchSingers(
  ctx: QQRequestContext,
  keyword: string,
  page: number,
  limit: number,
): Promise<QQMusicSearchResult> {
  const data = asObject(await cgi(ctx, {
    module: 'music.search.SearchCgiService',
    method: 'DoSearchForQQMusicDesktop',
    param: {
      remoteplace: 'txt.mqq.all',
      searchid: String(Date.now()),
      search_type: 1,
      query: keyword,
      page_num: page,
      num_per_page: limit,
      grp: 1,
    },
  }, {
    ct: 23,
    cv: 0,
    platform: 'h5',
    uin: 0,
  }))
  const meta = asObject(data.meta)
  const list = asArray(asObject(asObject(data.body).singer).list)
  const items = list
    .map(entry => normalizeSearchHit('singer', entry))
    .filter((item): item is QQMusicSearchItem => item !== null)
  const total = asNumber(meta.sum) ?? asNumber(meta.estimate_sum) ?? 0
  return {type: 'singer', keyword, page, limit, total, items}
}

/** Convenience helper returning only the songs of a search. */
export async function searchSongs(
  ctx: QQRequestContext,
  keyword: string,
  options: PageOptions = {},
): Promise<{total: number; songs: QQMusicSong[]}> {
  const result = await search(ctx, keyword, 'song', options)
  return {
    total: result.total,
    songs: result.items.flatMap((item) => (item.song ? [item.song] : [])),
  }
}

/** Search suggestions for the given keyword (smartbox). */
export async function suggest(
  ctx: QQRequestContext,
  keyword: string,
): Promise<{songs: string[]; singers: string[]}> {
  const http = fcgiAgent(ctx)
  const response = await http.get(
    'https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg',
    {key: keyword, format: 'json', inCharset: 'utf-8', outCharset: 'utf-8'},
    REFERER,
  )
  if (!response.ok) return {songs: [], singers: []}
  const payload = asObject(await response.json())
  const data = asObject(payload.data)
  const songs = asArray(asObject(data.song).itemlist)
    .map((item) => asString(asObject(item).word))
    .filter((word): word is string => word !== null)
  const singers = asArray(asObject(data.singer).itemlist)
    .map((item) => asString(asObject(item).word))
    .filter((word): word is string => word !== null)
  return {songs, singers}
}

function normalizeSearchHit(type: QQMusicSearchType, entry: unknown): QQMusicSearchItem | null {
  switch (type) {
    case 'song': {
      const song = normalizeSong(entry)
      return song ? {type, song} : null
    }
    case 'singer': {
      const record = asObject(entry)
      const mid = asString(record.singerMID) ?? asString(record.singermid) ?? asString(record.mid)
      const name = asString(record.singerName) ?? asString(record.singername) ?? asString(record.name)
      if (!mid || !name) return null
      return {
        type,
        singer: {
          mid,
          name,
          avatar: asString(record.singerPic) ?? asString(record.singer_pic),
          songCount: asNumber(record.songNum),
          albumCount: asNumber(record.albumNum),
        },
      }
    }
    case 'album': {
      const record = asObject(entry)
      const mid = asString(record.albumMID) ?? asString(record.albummid)
      const name = asString(record.albumName) ?? asString(record.albumname)
      if (!mid || !name) return null
      return {
        type,
        album: {
          mid,
          name,
          cover: asString(record.albumPic) ?? asString(record.albumpic),
          singers: asArray(record.singer_list).map(normalizeSinger).filter((s): s is QQMusicSinger => s !== null),
          songCount: asNumber(record.song_count) ?? asNumber(record.songCount),
        },
      }
    }
    case 'playlist': {
      const record = asObject(entry)
      const disstid = asNumber(record.dissid) ?? asNumber(record.disstid)
      const name = asString(record.dissname) ?? asString(record.diss_name)
      if (disstid === null || !name) return null
      const creator = asObject(record.creator)
      return {
        type,
        playlist: {
          disstid,
          name,
          picUrl: asString(record.imgurl) ?? asString(record.logo) ?? asString(record.picurl),
          creatorName: asString(creator.name) ?? asString(record.nickname),
          songCount: asNumber(record.song_count) ?? asNumber(record.songnum),
          listenCount: asNumber(record.listennum) ?? asNumber(record.listen_num),
        },
      }
    }
    case 'mv': {
      const record = asObject(entry)
      const name = asString(record.mv_name) ?? asString(record.mvName)
      if (!name) return null
      return {
        type,
        mv: {
          id: asNumber(record.mv_id) ?? asNumber(record.mvID),
          name,
          cover: asString(record.mv_pic_url) ?? asString(record.mvPicUrl),
          duration: asNumber(record.duration),
          singers: asArray(record.singer_list).map(normalizeSinger).filter((s): s is QQMusicSinger => s !== null),
        },
      }
    }
    default:
      return null
  }
}
