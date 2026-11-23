/**
 * Singer detail and song list.
 */

import {cgi, type QQRequestContext} from '../http'
import type {QQMusicSingerDetail, QQMusicSong} from '../types'
import {asArray, asNumber, asObject, asString} from '../util'
import {normalizeSong} from './normalize'
import {resolvePage, type PageOptions} from './options'

/** Singer basic info: name, avatar and introduction. */
export async function getSingerInfo(ctx: QQRequestContext, singerMid: string): Promise<QQMusicSingerDetail> {
  const data = asObject(
    await cgi(ctx, {
      module: 'music.musichallSinger.SingerInfoInter',
      method: 'GetSingerDetail',
      param: {
        singer_mids: [singerMid],
        group_singer: 1,
        wiki_singer: 0,
        ex_singer: 1,
        pic: 1,
        photos: 0,
      },
    }),
  )
  const entry = asArray(data.singer_list).map(asObject)[0] ?? {}
  const basic = asObject(entry.basic_info)
  const ex = asObject(entry.ex_info)
  const pic = asObject(entry.pic)
  return {
    mid: asString(basic.singer_mid) ?? asString(entry.singer_mid) ?? singerMid,
    name: asString(basic.name) ?? asString(entry.name),
    avatar: asString(pic.pic) ?? asString(pic.big_white) ?? asString(entry.avatar),
    introduction: asString(ex.desc) ?? asString(entry.introduction),
    raw: data,
  }
}

/** Singer song list (hot or latest order). */
export async function getSingerSongs(
  ctx: QQRequestContext,
  singerMid: string,
  options: PageOptions & {order?: 'hot' | 'latest'} = {},
): Promise<{total: number; songs: QQMusicSong[]}> {
  const {page, limit} = resolvePage(options, 30)
  const data = asObject(
    await cgi(ctx, {
      module: 'musichall.song_list_server',
      method: 'GetSingerSongList',
      param: {
        singerMid: singerMid,
        order: options.order === 'latest' ? 0 : 1,
        number: limit,
        begin: (page - 1) * limit,
      },
    }),
  )
  const total = asNumber(data.totalNum) ?? 0
  // Each entry nests the song payload under `songInfo`.
  const songs = asArray(data.songList)
    .map((entry) => normalizeSong(asObject(entry).songInfo ?? entry))
    .filter((song): song is QQMusicSong => song !== null)
  return {total, songs}
}
