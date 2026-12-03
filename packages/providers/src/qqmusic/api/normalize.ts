/**
 * Normalize the inconsistent song / singer / album shapes returned upstream.
 */

import { membershipFromPay } from '../membership'
import { declaredSize, QUALITY_SPEC, type QQMusicPlayQuality } from '../types/play'
import type { QQMusicAlbum, QQMusicSinger, QQMusicSong } from '../types'
import { asArray, asNumber, asObject, asString, type Json } from '../util'
import { hasCatalogPageAfter } from './options'

export function normalizeSinger(value: unknown): QQMusicSinger | null {
  const record = asObject(value)
  const mid = asString(record.mid) ?? asString(record.singermid)
  const name = asString(record.name) ?? asString(record.singername)
  if (!name) return null
  return { mid: mid ?? '', id: asNumber(record.id) ?? undefined, name }
}

function normalizeAlbum(record: Json): QQMusicAlbum | null {
  const mid = asString(record.albummid) ?? asString(record.mid)
  const name = asString(record.albumname) ?? asString(record.albumName) ?? asString(record.name)
  if (!mid || !name) return null
  return { mid, id: asNumber(record.albumid) ?? asNumber(record.id) ?? undefined, name }
}

/**
 * Reads the declared size of every tier from `file`.
 *
 * The tier list is the source of truth: a field the payload omits (or reports as
 * 0) means the master does not carry that tier, which is what lets a quality
 * menu tell "this track has no lossless version" apart from "your plan cannot
 * stream it".
 */
export function normalizeSizes(file: Json): Partial<Record<QQMusicPlayQuality, number | null>> {
  const sizes: Partial<Record<QQMusicPlayQuality, number | null>> = {}
  for (const [tier, spec] of Object.entries(QUALITY_SPEC)) {
    const value = declaredSize(file, spec.sizeKey)
    // Zero is kept: it is the platform saying "this master has no such file",
    // which is exactly what tells a locked row apart from a missing tier.
    if (value !== null)
      sizes[tier as QQMusicPlayQuality] = value
  }
  return sizes
}

/**
 * The platform's own hook position, in seconds.
 *
 * `try_begin` is where QQ's preview players start, and it is normally the first
 * line of the chorus — which makes it the one hook signal a provider can hand
 * over without guessing. `try_end` is deliberately ignored: it marks where the
 * preview *stops*, not where the chorus ends, and a single marker only needs the
 * start. A catalogue entry with no interval reports 0, which yields null.
 */
export function normalizeHook(file: Json): number | null {
  const hookMs = asNumber(file.try_begin)
  if (hookMs === null || !Number.isFinite(hookMs) || hookMs <= 0)
    return null
  return hookMs / 1000
}

export function normalizeSong(value: unknown): QQMusicSong | null {  const record = asObject(value)
  // Some endpoints nest the song payload under a `song` key.
  const song = asObject(record.song ?? record)
  const mid = asString(song.mid) ?? asString(song.songmid)
  const name = asString(song.name) ?? asString(song.songname) ?? asString(song.title)
  if (!mid || !name) return null
  const file = asObject(song.file)
  // `album` may be a nested object or flat albummid/albumname fields
  // depending on the endpoint (classic fcgi returns flat fields).
  const albumRecord = asObject(song.album)
  const album = normalizeAlbum(albumRecord.mid || albumRecord.name ? albumRecord : song)
  const pay = asObject(song.pay)
  return {
    mid,
    id: asNumber(song.id) ?? asNumber(song.songid) ?? undefined,
    name,
    singers: asArray(song.singer).map(normalizeSinger).filter((s): s is QQMusicSinger => s !== null),
    album,
    interval: asNumber(song.interval),
    mediaMid: asString(file.media_mid) ?? asString(song.media_mid),
    membership: membershipFromPay(pay),
    sizes: normalizeSizes(file),
    hookAt: normalizeHook(file),
    pay,
  }
}

export function normalizeCatalogSongPage(data: Json, begin: number, limit: number) {
  const total = asNumber(data.totalNum)
  const entries = asArray(data.songList)
  return {
    total: total ?? 0,
    songs: entries
      .map(entry => normalizeSong(asObject(entry).songInfo ?? entry))
      .filter((song): song is QQMusicSong => song !== null),
    hasMore: hasCatalogPageAfter(begin, limit, entries.length, total),
  }
}
