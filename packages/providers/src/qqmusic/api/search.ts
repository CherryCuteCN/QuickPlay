/**
 * Keyword search and smartbox suggestions.
 *
 * Search goes through `music.search.SearchCgiService.DoSearchForQQMusicDesktop`
 * on `musicu.fcg`. The classic `client_search_cp` fcgi endpoint this module used
 * to call now answers HTTP 500 with an empty body, which surfaced as a bare
 * `JSON.parse` failure rather than an upstream error.
 *
 * The desktop request envelope (`ct: 24`, `platform: yqq.json`) answers with an
 * empty list for every tab, so requests are sent with the mobile web client's
 * envelope instead, which returns the tab `search_type` names. None of this
 * needs a login session.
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

/**
 * The mobile web `comm` envelope.
 *
 * `uin: 0` keeps the answer on the public catalog: these results are not
 * personalised, so asking as the guest makes the response independent of
 * whether the listener happens to be signed in.
 */
const COMM: Json = {ct: 23, cv: 0, platform: 'h5', uin: 0}

/**
 * Where each tab's payload lives under `data.body`.
 *
 * Playlists are the odd one out: the tab is `songlist`, not `playlist`.
 */
const BODY_KEYS: Record<QQMusicSearchType, string> = {
  song: 'song',
  singer: 'singer',
  album: 'album',
  playlist: 'songlist',
  mv: 'mv',
}

export async function search(
  ctx: QQRequestContext,
  keyword: string,
  type: QQMusicSearchType = 'song',
  options: PageOptions = {},
): Promise<QQMusicSearchResult> {
  const {page, limit} = resolvePage(options, 30)
  const data = asObject(await cgi(ctx, {
    module: 'music.search.SearchCgiService',
    method: 'DoSearchForQQMusicDesktop',
    param: {
      remoteplace: 'txt.mqq.all',
      searchid: String(Date.now()),
      search_type: SEARCH_TYPE_PARAMS[type],
      query: keyword,
      page_num: page,
      num_per_page: limit,
      grp: 1,
    },
  }, COMM))

  const meta = asObject(data.meta)
  const section = asObject(asObject(data.body)[BODY_KEYS[type]])
  const rawItems = asArray(section.list)
  const items = rawItems
    .map((entry) => normalizeSearchHit(type, entry))
    .filter((item): item is QQMusicSearchItem => item !== null)

  // `sum` is the tab's own count, capped at 999 for songs. `estimate_sum` is a
  // platform estimate — an order of magnitude too high — so it is only a
  // fallback for a payload that omits `sum` entirely.
  const total = asNumber(meta.sum) ?? asNumber(meta.estimate_sum) ?? 0
  return {type, keyword, page, limit, total, items}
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
    {headers: {Referer: 'https://y.qq.com/'}},
  )
  if (!response.ok) return {songs: [], singers: []}
  // Suggestions are a nicety, so a malformed body degrades to "no suggestions"
  // instead of failing the caller's keyword flow.
  const text = await response.text().catch(() => '')
  if (text.trim() === '') return {songs: [], singers: []}
  let payload: Json
  try {
    payload = asObject(JSON.parse(text))
  }
  catch {
    return {songs: [], singers: []}
  }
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
          songCount: asNumber(record.songNum) ?? asNumber(record.songnum),
          albumCount: asNumber(record.albumNum) ?? asNumber(record.albumnum),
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
