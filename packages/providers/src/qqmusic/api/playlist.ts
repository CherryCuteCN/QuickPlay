/**
 * Playlist detail, share-URL parsing, and interval watching.
 */

import {cgi, QQMusicApiError, type QQRequestContext} from '../http'
import type {QQMusicPlaylistDetail, QQMusicPlaylistInfo, QQMusicSong} from '../types'
import {asArray, asNumber, asObject, asString} from '../util'
import {normalizeSong} from './normalize'
import {resolvePage, type PageOptions, type PlaylistWatcherHandle, type PlaylistWatchOptions} from './options'

/**
 * Extract the playlist (diss) id from a share URL such as
 * `https://y.qq.com/n/ryqq/playlist/8322198410`,
 * `https://i.y.qq.com/...?id=8322198410` or `?disstid=8322198410`.
 */
export function parsePlaylistId(source: string): string | null {
  if (/^\d+$/.test(source.trim())) return source.trim()
  const disstid = /(?:\?|&|;)disstid=(\d{4,})/.exec(source)?.[1]
  if (disstid) return disstid
  const pathId = /\/playlist\/(\d{4,})/.exec(source)?.[1]
  if (pathId) return pathId
  const queryId = /(?:\?|&|;)id=(\d{4,})/.exec(source)?.[1]
  if (queryId) return queryId
  return null
}

/** Playlist detail (meta + songs). `input` accepts an id or a share URL. */
export async function getPlaylistDetail(
  ctx: QQRequestContext,
  input: string | number,
  options: PageOptions = {},
): Promise<QQMusicPlaylistDetail> {
  const disstid = parsePlaylistId(String(input))
  if (!disstid) throw new QQMusicApiError(-1, `cannot parse a playlist id from: ${input}`)
  const {page, limit} = resolvePage(options, 100)
  const data = asObject(
    await cgi(ctx, {
      module: 'music.srfDissInfo.DissInfo',
      method: 'CgiGetDiss',
      param: {
        disstid: Number(disstid),
        dirid: 0,
        tag: true,
        song_begin: (page - 1) * limit,
        song_num: limit,
        userinfo: true,
        orderlist: true,
        onlysonglist: false,
      },
    }),
  )
  const info = normalizePlaylistInfo(data.dirinfo)
  const songs = asArray(data.songlist).map(normalizeSong).filter((song): song is QQMusicSong => song !== null)
  const total = asNumber(data.song_count) ?? asNumber(asObject(data.dirinfo).song_count) ?? songs.length
  if (!info) {
    throw new QQMusicApiError(-1, `playlist ${disstid} not found or inaccessible`)
  }
  return {
    info,
    songs,
    total,
    hasMore: page * limit < total,
  }
}

/**
 * Watch a playlist for changes on a fixed interval. Returns a handle to stop
 * or to force a refresh immediately.
 */
export function watchPlaylist(
  context: () => QQRequestContext,
  input: string | number,
  options: PlaylistWatchOptions = {},
): PlaylistWatcherHandle {
  const intervalMs = Math.max(5000, options.intervalMs ?? 60000)
  const limit = options.limit ?? 100
  let timer: ReturnType<typeof setInterval> | null = null
  let inFlight: Promise<QQMusicPlaylistDetail | null> | null = null
  let lastSignature: string | null = null
  let stopped = false

  const fetchOnce = async (): Promise<QQMusicPlaylistDetail | null> => {
    if (inFlight) return inFlight
    const run = (async () => {
      try {
        const detail = await getPlaylistDetail(context(), input, {limit})
        const signature = `${detail.info.disstid}:${detail.total}:${detail.songs.map((song) => song.mid).join(',')}`
        if (options.alwaysNotify || signature !== lastSignature) {
          lastSignature = signature
          options.onChange?.(detail)
        }
        return detail
      } catch (error) {
        options.onError?.(error)
        return null
      } finally {
        inFlight = null
      }
    })()
    inFlight = run
    return run
  }

  if (options.immediate ?? true) void fetchOnce()
  timer = setInterval(() => void fetchOnce(), intervalMs)

  return {
    stop() {
      stopped = true
      if (timer) {
        clearInterval(timer)
        timer = null
      }
    },
    refresh: async () => (stopped ? null : fetchOnce()),
  }
}

function normalizePlaylistInfo(value: unknown): QQMusicPlaylistInfo | null {
  const record = asObject(value)
  const disstid = asNumber(record.disstid) ?? asNumber(record.id)
  const name = asString(record.title) ?? asString(record.dissname) ?? asString(record.diss_name)
  if (disstid === null || !name) return null
  const creator = asObject(record.creator)
  return {
    disstid,
    name,
    picUrl: asString(record.picurl) ?? asString(record.logo) ?? asString(record.imgurl),
    creatorName:
      asString(creator.nick) ??
      asString(record.nickname) ??
      asString(record.host_nick) ??
      asString(record.hostname),
    songCount: asNumber(record.songnum) ?? asNumber(record.song_count) ?? asNumber(record.song_cnt),
    updateTime: asNumber(record.mtime) ?? asNumber(record.update_time) ?? asNumber(record.song_update_time),
  }
}
