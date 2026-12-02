/**
 * The listener's own library: playlists and the "liked" collection.
 *
 * Three facts below were read off live payloads from a signed-in account rather
 * than guessed, because each one silently produced an empty shelf when guessed:
 *
 * 1. **A playlist is addressed by `tid`, not by `dirId`.** The list endpoint
 *    (`PlaylistBaseRead / GetPlaylistByUin`) returns one row per playlist whose
 *    `dirId` names the *slot* — `201` is the platform's "liked" slot, `1`/`2`/`3`
 *    are a user's own slots — while `tid` is the id the detail endpoint actually
 *    accepts. Asking for `disstid: 201` answers `-100006 tmem error`, which is
 *    why a hard-coded id looked like "the platform refuses".
 * 2. **The field names are `dirName` / `songNum` / `picUrl` / `uin` / `nick`.**
 *    The classic fcgi spellings (`dissname`, `songnum`, `creator`) are not what
 *    this module returns, so reading only those yielded nameless, count-less rows
 *    that were then dropped as unusable.
 * 3. **There is no recent-play endpoint for a web client.** Sixteen candidate
 *    module names — the plausible `*PlayHistory*`, `*RecentPlay*`, `*History*`
 *    families — all answer `500003` (no such module) on a signed-in session, so
 *    the host keeps that shelf itself. `library()` reports it as unsupported by
 *    returning null rather than an empty list that would read as "you never
 *    played anything".
 */

import { cgi, type QQRequestContext } from '../http'
import type { QQMusicSong } from '../types'
import { asArray, asNumber, asString, asObject } from '../util'
import { normalizeSong } from './normalize'

/** The `dirId` of the platform's own liked-songs slot. */
export const LIKED_DIR_ID = 201

/** One row of the listener's playlist shelf. */
export interface QQMusicLibraryPlaylist {
  /** The id the detail endpoint accepts (`tid`). */
  id: string
  name: string
  cover: string | null
  owner: string | null
  songCount: number | null
  /** `liked` for the platform's own collection, null for a user playlist. */
  system: 'liked' | null
}

export interface QQMusicPlaylistList {
  playlists: QQMusicLibraryPlaylist[]
  total: number
  hasMore: boolean
  /** The signed-in account's uin, as the list itself reports it. */
  uin: string | null
}

/**
 * Codes that mean "this call was refused", as opposed to "the answer is empty".
 *
 * `80030` is the documented not-signed-in answer for the playlist list; the
 * `5000xx` family is what this client sees when the module is not exposed to it
 * at all. Any of them with no credential present is simply "no session".
 */
function isSessionRefusal(error: unknown): boolean {
  const code = asNumber(asObject(error).code)
  return code === 80030 || code === 500000 || code === 500003
}

/**
 * The listener's playlists, newest first.
 *
 * `GetPlaylistByUin` is the only list endpoint that resolves for this client.
 * Paging is by offset, which is the shape this call takes.
 *
 * The platform's own "liked" row is kept in the answer (`system: 'liked'`) rather
 * than filtered out here: its `tid` is what the liked shelf needs, and a caller
 * cannot reconstruct it from a hard-coded id.
 */
export async function getLibraryPlaylists(
  ctx: QQRequestContext,
  uin: string,
  options: { page?: number, limit?: number } = {},
): Promise<QQMusicPlaylistList | null> {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 50))
  const offset = (page - 1) * limit
  try {
    const data = asObject(
      await cgi(ctx, {
        module: 'music.musicasset.PlaylistBaseRead',
        method: 'GetPlaylistByUin',
        param: { uin, offset, num: limit },
      }),
    )
    const raw = asArray(data.v_playlist)
    const total = asNumber(data.total) ?? raw.length
    const playlists = raw.flatMap((entry) => {
      const playlist = normalizePlaylist(entry)
      return playlist ? [playlist] : []
    })
    return {
      playlists,
      total,
      hasMore: offset + raw.length < total,
      uin: asString(asObject(raw[0]).uin),
    }
  }
  catch (error) {
    // A signed-out client is answered with a refusal, not an empty list.
    if (!ctx.credential || isSessionRefusal(error))
      return null
    throw error
  }
}

/**
 * One page of the platform's liked collection.
 *
 * Addressed by the `tid` the list endpoint reported. `LIKED_DIR_ID` is sent as
 * `dirid` because the detail endpoint uses it to pick which slot's ordering to
 * apply, but it is not the id being opened.
 */
export async function getLikedPage(
  ctx: QQRequestContext,
  tid: string,
  options: { page?: number, limit?: number } = {},
): Promise<{ songs: QQMusicSong[], total: number, hasMore: boolean }> {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 50))
  const disstid = asNumber(tid)
  if (disstid === null)
    return { songs: [], total: 0, hasMore: false }
  try {
    const data = asObject(
      await cgi(ctx, {
        module: 'music.srfDissInfo.DissInfo',
        method: 'CgiGetDiss',
        param: {
          disstid,
          dirid: LIKED_DIR_ID,
          tag: true,
          song_begin: (page - 1) * limit,
          song_num: limit,
          userinfo: true,
          orderlist: true,
          onlysonglist: false,
        },
      }),
    )
    const songs = asArray(data.songlist)
      .map(normalizeSong)
      .filter((song): song is QQMusicSong => song !== null)
    const info = asObject(data.dirinfo)
    const total = asNumber(data.total_song_num)
      ?? asNumber(info.songnum)
      ?? songs.length
    return { songs, total, hasMore: page * limit < total }
  }
  catch (error) {
    // Same rule as the playlist shelf: a session refusal is an empty shelf the
    // view can explain, anything else is a real failure.
    if (!ctx.credential || isSessionRefusal(error))
      return { songs: [], total: 0, hasMore: false }
    throw error
  }
}

/**
 * One `v_playlist` entry in the shape the shelf renders.
 *
 * All three of the fields a row needs are spelled the way this module spells
 * them (`dirName`, `songNum`, `picUrl`); the classic fcgi aliases are kept only
 * as fallbacks so a future payload rename degrades instead of blanking the row.
 */
function normalizePlaylist(value: unknown): QQMusicLibraryPlaylist | null {
  const record = asObject(value)
  // `tid` is the addressable id. A row without one cannot be opened, so it is
  // not a playlist this shelf can show.
  const id = asString(record.tid) ?? asString(record.disstid) ?? asString(record.dissid)
  if (!id)
    return null
  const name = asString(record.dirName) ?? asString(record.dissname) ?? asString(record.diss_name) ?? ''
  const dirId = asNumber(record.dirId) ?? asNumber(record.dirid)
  const nick = asString(record.nick)
  return {
    id,
    name: name.trim(),
    cover: asString(record.picUrl) ?? asString(record.bigpicUrl) ?? asString(record.logo) ?? asString(record.picurl),
    owner: nick && nick.trim().length > 0 ? nick : null,
    songCount: asNumber(record.songNum) ?? asNumber(record.songnum) ?? asNumber(record.song_count),
    system: dirId === LIKED_DIR_ID ? 'liked' : null,
  }
}
