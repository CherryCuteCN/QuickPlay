/**
 * Song detail and lyrics.
 *
 * Lyrics come from `GetPlayLyricInfo` with the translation track and the
 * word-timed sheet requested at once. The platform answers with whichever lyric
 * format it has for the track — QRC when the words are timed, LRC otherwise —
 * and `readLyric` ranks them, so a track with word timings is never drawn from
 * line starts alone.
 */

import {emptyLyricSheet} from '../../music/lyric'
import {cgi, type QQRequestContext} from '../http'
import type {QQMusicLyric, QQMusicPlayQuality, QQMusicSong} from '../types'
import {asArray, asObject, asString} from '../util'
import {readLyric} from '../lyric'
import {normalizeSizes, normalizeSong} from './normalize'
/**
 * The audio files one track declares, from the endpoint that actually reports
 * the whole tier list.
 *
 * `pf_song_detail_svr` answers the catalog questions (name, singers, album) but
 * routinely omits the modern-quality fields, so a Hi-Res or master file would be
 * reported as "this track has no such master". The client endpoint used here is
 * the one QQ's own players call for exactly this purpose.
 */
export async function getTrackFile(
  ctx: QQRequestContext,
  songmid: string,
): Promise<{ mediaMid: string | null, sizes: Partial<Record<QQMusicPlayQuality, number | null>> } | null> {
  if (!songmid) return null
  const data = asObject(
    await cgi(ctx, {
      module: 'music.trackInfo.UniformRuleCtrl',
      method: 'CgiGetTrackInfo',
      param: {
        // ctx=0 / client=1 is the "give me the file table" flavor of this call.
        ctx: 0,
        client: 1,
        types: [0],
        modify_stamp: [0],
        mids: [songmid],
      },
    }),
  )
  const track = asObject(asArray(data.tracks)[0])
  const file = asObject(track.file)
  if (Object.keys(file).length === 0) return null
  return {
    mediaMid: asString(file.media_mid),
    sizes: normalizeSizes(file),
  }
}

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

/**
 * The lyric sheet for one track.
 *
 * The endpoint answers whichever format it has for the track and `readLyric`
 * ranks them, so a track with word timings is never drawn from line starts
 * alone. Empty `lines` is a real answer — an instrumental — and is distinct from
 * a failed lookup, which the caller sees as a thrown error.
 */
export async function getLyric(ctx: QQRequestContext, songmid: string): Promise<QQMusicLyric> {
  if (!songmid) return emptyLyricSheet('qqmusic', songmid)
  const data = asObject(
    await cgi(ctx, {
      module: 'music.musichallSong.PlayLyricInfo',
      method: 'GetPlayLyricInfo',
      param: {
        songMID: songmid,
        songID: 0,
        // The translation track, and the word-timed sheet. `crypt: 1` is what
        // unlocks QRC: with it off the platform answers line-timed LRC only,
        // which is the format the view had to guess a rhythm from. `qrc: 1`
        // asks for the word level explicitly, and a track without one still
        // answers — with LRC inside the same encrypted envelope.
        trans: 1,
        crypt: 1,
        lrc_t: 0,
        qrc: 1,
        qrc_t: 0,
        type: 1,
      },
    }),
  )
  const lyric = asString(data.lyric)
  const translation = asString(data.trans)
  // `crypt` is echoed back on every payload, so a platform that stops encrypting
  // does not turn every track into a failed decode.
  const encrypted = Number(data.crypt) === 1
  return readLyric(songmid, {lyric, translation, encrypted})
}
