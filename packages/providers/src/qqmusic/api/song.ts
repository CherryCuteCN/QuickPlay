/**
 * Song detail and lyrics.
 */

import {cgi, fcgiAgent, type QQRequestContext} from '../http'
import type {QQMusicLyric, QQMusicSong} from '../types'
import {asObject, asString, decodeBase64Utf8} from '../util'
import {normalizeSong} from './normalize'

export async function getSongInfo(ctx: QQRequestContext, songmid: string): Promise<QQMusicSong | null> {
  const data = asObject(
    await cgi(ctx, {
      module: 'music.pf_song_detail_svr',
      method: 'get_song_detail_yqq',
      param: {song_mid: songmid},
    }),
  )
  return normalizeSong(asObject(data.track_info))
}

export async function getLyric(ctx: QQRequestContext, songmid: string): Promise<QQMusicLyric> {
  const http = fcgiAgent(ctx)
  const response = await http.get(
    'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg',
    {
      songmid,
      pcachetime: Date.now(),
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
    {headers: {Referer: 'https://y.qq.com/'}},
  )
  if (!response.ok) return {lyricBase64: null, translationBase64: null, lyric: null, translation: null}
  const payload = asObject(await response.json())
  const lyricBase64 = asString(payload.lyric)
  const translationBase64 = asString(payload.trans)
  return {
    lyricBase64,
    translationBase64,
    lyric: decodeBase64Utf8(lyricBase64),
    translation: decodeBase64Utf8(translationBase64),
  }
}
