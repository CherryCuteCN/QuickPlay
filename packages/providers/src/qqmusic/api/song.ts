/**
 * Song detail and lyrics.
 *
 * Lyrics come from `GetPlayLyricInfo` with the translation track requested.
 * The original and the translation are separate LRC bodies that share
 * timestamps; `lines` pairs them and converts each tag to seconds.
 */

import {cgi, type QQRequestContext} from '../http'
import type {QQMusicLyric, QQMusicLyricLine, QQMusicSong} from '../types'
import {asObject, asString, decodeBase64Utf8} from '../util'
import {normalizeSong} from './normalize'

const TIMESTAMP = /\[(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)\]/g
const OFFSET = /\[offset:\s*(-?\d+)\s*\]/i

interface TimedText {
  timeMs: number
  text: string
}

/** Parse an LRC body into timed lines. Metadata tags (`[ti:]`, `[ar:]`, …) are dropped. */
function parseLrc(source: string | null): TimedText[] {
  if (!source) return []
  const offsetMs = Number(source.match(OFFSET)?.[1] ?? 0)
  const lines: TimedText[] = []
  for (const rawLine of source.split(/\r?\n/)) {
    const stamps: number[] = []
    TIMESTAMP.lastIndex = 0
    for (const match of rawLine.matchAll(TIMESTAMP)) {
      const minutes = Number(match[1])
      const seconds = Number(match[2])
      stamps.push(minutes * 60_000 + Math.round(seconds * 1000))
    }
    if (stamps.length === 0) continue
    const text = rawLine.replace(TIMESTAMP, '').trim()
    for (const stamp of stamps) {
      lines.push({timeMs: Math.max(0, stamp + offsetMs), text})
    }
  }
  return lines
}

/** QQ uses `//` as an empty translation placeholder for a timestamp. */
function usableTranslation(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed || trimmed === '//') return null
  return trimmed
}

/**
 * Pair original and translation lines that share a timestamp.
 * Extra translation lines with no original are kept so neither language is dropped.
 */
function alignLyrics(lyric: string | null, translation: string | null): QQMusicLyricLine[] {
  const translated = new Map<number, string[]>()
  for (const line of parseLrc(translation)) {
    const text = usableTranslation(line.text)
    if (!text) continue
    const bucket = translated.get(line.timeMs)
    if (bucket) bucket.push(text)
    else translated.set(line.timeMs, [text])
  }

  const lines: QQMusicLyricLine[] = parseLrc(lyric).map((line) => {
    const bucket = translated.get(line.timeMs)
    const paired = bucket?.shift() ?? null
    if (bucket && bucket.length === 0) translated.delete(line.timeMs)
    return {time: line.timeMs / 1000, text: line.text, translation: paired}
  })

  for (const [timeMs, texts] of translated) {
    for (const text of texts) {
      lines.push({time: timeMs / 1000, text: '', translation: text})
    }
  }
  lines.sort((a, b) => a.time - b.time)
  return lines
}

const EMPTY_LYRIC: QQMusicLyric = {
  lyricBase64: null,
  translationBase64: null,
  lyric: null,
  translation: null,
  lines: [],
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

export async function getLyric(ctx: QQRequestContext, songmid: string): Promise<QQMusicLyric> {
  if (!songmid) return EMPTY_LYRIC
  const data = asObject(
    await cgi(ctx, {
      module: 'music.musichallSong.PlayLyricInfo',
      method: 'GetPlayLyricInfo',
      param: {
        songMID: songmid,
        songID: 0,
        // Ask for the second-language track. crypt stays off so the body is LRC, not QRC.
        trans: 1,
        crypt: 0,
        type: 1,
      },
    }),
  )
  const lyricBase64 = asString(data.lyric)
  const translationBase64 = asString(data.trans)
  const lyric = decodeBase64Utf8(lyricBase64)
  const translation = decodeBase64Utf8(translationBase64)
  return {
    lyricBase64,
    translationBase64,
    lyric,
    translation,
    lines: alignLyrics(lyric, translation),
  }
}
