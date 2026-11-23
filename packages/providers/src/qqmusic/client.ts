/**
 * QQ Music client.
 *
 * A self-contained client for QQ Music's web endpoints. All requests go
 * through `musicu.fcg` (or the legacy fcgi endpoints) using the same payload
 * shapes that the qq-music-api / community libraries have verified against
 * the live service. Requests should run in a Node-like context (Electron
 * main process or a server runtime) — browsers block these hosts by CORS.
 */

import { CookieJar, createHttpAgent, musicuCall, musicuRequest, QQMusicApiError, type CgiCall } from './http'
import { credentialToCookieHeader, type QQMusicCredential } from './credential'
import { QQMusicQrLogin, type QQMusicQrCode, type QQMusicQrResult, type QrLoginWaitOptions } from './auth'
import {
  asArray,
  asNumber,
  asObject,
  asString,
  createGuid,
  decodeBase64Utf8,
  hash33,
  type Json,
} from './utils'
import {
  QUALITY_FILE_FORMAT,
  SEARCH_TYPE_PARAMS,
  type QQMusicAlbum,
  type QQMusicLyric,
  type QQMusicPlayInfo,
  type QQMusicPlayQuality,
  type QQMusicPlaylistDetail,
  type QQMusicPlaylistInfo,
  type QQMusicSearchItem,
  type QQMusicSearchResult,
  type QQMusicSearchType,
  type QQMusicSinger,
  type QQMusicSingerDetail,
  type QQMusicSong,
} from './types'

/* ------------------------------------------------------------------ */
/* Normalization helpers                                              */
/* ------------------------------------------------------------------ */

function normalizeSinger(value: unknown): QQMusicSinger | null {
  const record = asObject(value)
  const mid = asString(record.mid) ?? asString(record.singermid)
  const name = asString(record.name) ?? asString(record.singername)
  if (!name) return null
  return {mid: mid ?? '', id: asNumber(record.id) ?? undefined, name}
}

function normalizeSong(value: unknown): QQMusicSong | null {
  const record = asObject(value)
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
  return {
    mid,
    id: asNumber(song.id) ?? asNumber(song.songid) ?? undefined,
    name,
    singers: asArray(song.singer).map(normalizeSinger).filter((s): s is QQMusicSinger => s !== null),
    album,
    interval: asNumber(song.interval),
    mediaMid: asString(file.media_mid) ?? asString(song.media_mid),
    pay: asObject(song.pay),
  }
}

function normalizeAlbum(record: Json): QQMusicAlbum | null {
  const mid = asString(record.albummid) ?? asString(record.mid)
  const name = asString(record.albumname) ?? asString(record.albumName) ?? asString(record.name)
  if (!mid || !name) return null
  return {mid, id: asNumber(record.albumid) ?? asNumber(record.id) ?? undefined, name}
}

/** Parse an fcgi response, tolerating jsonp callback wrappers. */
function parseJsonPayload(text: string): Json {
  try {
    return asObject(JSON.parse(text))
  } catch {
    const unwrapped = text.replace(/^[^(]*\(/, '').replace(/\)\s*;?\s*$/, '')
    return asObject(JSON.parse(unwrapped))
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

/* ------------------------------------------------------------------ */
/* Client                                                             */
/* ------------------------------------------------------------------ */

export interface QQMusicClientOptions {
  /** Initial credential; can be swapped later via `setCredential`. */
  credential?: QQMusicCredential | null
  /** Per-request timeout in ms (default 15000). */
  timeoutMs?: number
  /** Injectable fetch implementation (mainly for tests). */
  fetchImpl?: typeof fetch
}

export interface PageOptions {
  page?: number
  limit?: number
}

export interface PlaylistWatchOptions {
  /** Refresh interval in ms (default 60000). */
  intervalMs?: number
  /** Fetch once immediately before the first interval elapses (default true). */
  immediate?: boolean
  /** Number of songs fetched per refresh (default 100). */
  limit?: number
  /** Called with the fresh detail; only on actual changes by default. */
  onChange?: (detail: QQMusicPlaylistDetail) => void
  /** Called with every error; the watcher keeps running afterwards. */
  onError?: (error: unknown) => void
  /** Emit onChange even when nothing changed (default false). */
  alwaysNotify?: boolean
}

export interface PlaylistWatcherHandle {
  /** Cancel the interval. */
  stop(): void
  /** Run a refresh right now, outside the interval. */
  refresh(): Promise<QQMusicPlaylistDetail | null>
}

export class QQMusicClient {
  private credential: QQMusicCredential | null
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch | undefined

  constructor(options: QQMusicClientOptions = {}) {
    this.credential = options.credential ?? null
    this.timeoutMs = options.timeoutMs ?? 15000
    this.fetchImpl = options.fetchImpl
  }

  getCredential(): QQMusicCredential | null {
    return this.credential
  }

  setCredential(credential: QQMusicCredential | null): void {
    this.credential = credential
  }

  isLogin(): boolean {
    return Boolean(this.credential?.uin && this.credential?.musickey)
  }

  /** Start a QR login session (QQ connect). */
  createQrLogin(): QQMusicQrLogin {
    return new QQMusicQrLogin({timeoutMs: this.timeoutMs, fetchImpl: this.fetchImpl})
  }

  /* ---------------------------- auth ---------------------------- */

  /** Check whether the current credential is still accepted upstream. */
  async checkCredential(): Promise<boolean> {
    const credential = this.credential
    if (!credential?.uin || !credential.musickey) return false
    const jar = new CookieJar()
    const http = createHttpAgent(jar, {fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs})
    const response = await http.get(
      'https://c6.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg',
      {
        g_tk: hash33ForCookie(credential.musickey),
        format: 'json',
        inCharset: 'utf-8',
        outCharset: 'utf-8',
        notice: 0,
        cid: 205360838,
        needNewCode: 0,
        loginUin: credential.uin,
        hostUin: 0,
        userid: credential.uin,
        reqfrom: 1,
      },
      {cookie: cookieHeaderFor(credential), headers: {Referer: 'https://y.qq.com/'}},
    )
    if (!response.ok) return false
    const payload = asObject(await response.json())
    return (asNumber(payload.code) ?? -1) === 0
  }

  /**
   * Best-effort credential refresh through `music.login.LoginServer.Login`.
   * Throws when the upstream rejects the refresh (caller should re-login).
   */
  async refreshCredential(): Promise<QQMusicCredential> {
    const credential = this.credential
    if (!credential?.uin || !credential.musickey) {
      throw new QQMusicApiError(-1, 'no credential to refresh; log in first')
    }
    const param: Json = {
      musicid: credential.uin,
      musickey: credential.musickey,
      loginMode: 2,
    }
    if (credential.openid) param.openid = credential.openid
    if (credential.unionid) param.unionid = credential.unionid
    if (credential.refreshKey) param.refresh_key = credential.refreshKey
    if (credential.accessToken) {
      param.access_token = credential.accessToken
      param.refresh_token = credential.refreshKey ?? ''
      param.expired_in = credential.expiredIn ?? 0
    }
    const data = asObject(
      await musicuCall(
        {module: 'music.login.LoginServer', method: 'Login', param},
        {
          credential,
          commOverride: {tmeLoginType: credential.loginType ?? 2},
          timeoutMs: this.timeoutMs,
          fetchImpl: this.fetchImpl,
        },
      ),
    )
    const code = asNumber(data.code) ?? -1
    if (code !== 0) throw new QQMusicApiError(code, 'credential refresh failed')
    const musickey = asString(data.musickey) ?? credential.musickey
    this.credential = {...credential, musickey, createdAt: Date.now()}
    return this.credential
  }

  /* --------------------------- search --------------------------- */

  /**
   * Search songs / singers / albums / MVs / playlists.
   *
   * Implemented against the classic `client_search_cp` fcgi endpoint (the
   * same upstream the qq-music-api service uses); it works without a login
   * session. Playlists use the dedicated `client_music_search_songlist`.
   */
  async search(
    keyword: string,
    type: QQMusicSearchType = 'song',
    options: PageOptions = {},
  ): Promise<QQMusicSearchResult> {
    const page = Math.max(1, options.page ?? 1)
    const limit = Math.min(100, Math.max(1, options.limit ?? 30))
    const jar = new CookieJar()
    const http = createHttpAgent(jar, {fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs})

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
        {headers: {Referer: 'https://y.qq.com/'}},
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
        {headers: {Referer: 'https://y.qq.com/'}},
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

  /** Convenience helper returning only the songs of a search. */
  async searchSongs(keyword: string, options: PageOptions = {}): Promise<{total: number; songs: QQMusicSong[]}> {
    const result = await this.search(keyword, 'song', options)
    return {
      total: result.total,
      songs: result.items.flatMap((item) => (item.song ? [item.song] : [])),
    }
  }

  /** Search suggestions for the given keyword (smartbox). */
  async suggest(keyword: string): Promise<{songs: string[]; singers: string[]}> {
    const jar = new CookieJar()
    const http = createHttpAgent(jar, {fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs})
    const response = await http.get(
      'https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg',
      {key: keyword, format: 'json', inCharset: 'utf-8', outCharset: 'utf-8'},
      {headers: {Referer: 'https://y.qq.com/'}},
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

  /* ----------------------------- play ---------------------------- */

  /**
   * Resolve playable stream URLs via `vkey.GetVkeyServer.CgiGetVkey`.
   * Standard quality works without login; high qualities (320/flac) may
   * require a logged-in VIP account. The returned URLs are stable enough
   * for MSE playback shortly after being issued, but they expire — always
   * re-resolve before playing.
   */
  async getPlayInfos(
    songmids: string[],
    quality: QQMusicPlayQuality = '128',
    /** Optional media_mid per songmid, used to build vkey filenames. */
    mediaMids?: Record<string, string>,
  ): Promise<QQMusicPlayInfo[]> {
    if (songmids.length === 0) return []
    const guid = createGuid()
    const uin = this.credential?.uin ?? '0'
    const format = QUALITY_FILE_FORMAT[quality]
    const filename = songmids.map((mid) => `${format.prefix}${mediaMids?.[mid] ?? mid}${format.ext}`)
    const data = asObject(
      await this.cgi({
        module: 'vkey.GetVkeyServer',
        method: 'CgiGetVkey',
        param: {
          guid,
          songmid: songmids,
          songtype: songmids.map(() => 0),
          uin,
          loginflag: 1,
          platform: '20',
          filename,
        },
      }),
    )
    const sip = asArray(data.sip).map((entry) => asString(entry)).filter((entry): entry is string => entry !== null)
    const fallbackPrefix = sip[0] ?? 'http://ws.stream.qqmusic.qq.com/'
    const infos = new Map<string, QQMusicPlayInfo>()
    for (const entry of asArray(data.midurlinfo)) {
      const record = asObject(entry)
      const mid = asString(record.songmid)
      if (!mid) continue
      const purl = asString(record.purl)
      const sizeKey = sizeKeyForQuality(quality)
      infos.set(mid, {
        songmid: mid,
        url: purl ? (purl.startsWith('http') ? purl : `${fallbackPrefix}${purl}`) : null,
        quality,
        size: sizeKey ? asNumber(record[sizeKey]) : null,
      })
    }
    // Songs missing from the response get an explicit null entry.
    return songmids.map(
      (mid) => infos.get(mid) ?? {songmid: mid, url: null, quality, size: null},
    )
  }

  /** Resolve a single play URL (null when unavailable). */
  async getPlayUrl(songmid: string, quality: QQMusicPlayQuality = '128'): Promise<string | null> {
    const [info] = await this.getPlayInfos([songmid], quality)
    return info.url
  }

  /* ----------------------------- song ---------------------------- */

  async getSongInfo(songmid: string): Promise<QQMusicSong | null> {
    const data = asObject(
      await this.cgi({
        module: 'music.pf_song_detail_svr',
        method: 'get_song_detail_yqq',
        param: {song_mid: songmid},
      }),
    )
    return normalizeSong(asObject(data.track_info))
  }

  async getLyric(songmid: string): Promise<QQMusicLyric> {
    const jar = new CookieJar()
    const http = createHttpAgent(jar, {fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs})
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

  /* ---------------------------- singer --------------------------- */

  /** Singer basic info: name, avatar and introduction. */
  async getSingerInfo(singerMid: string): Promise<QQMusicSingerDetail> {
    const data = asObject(
      await this.cgi({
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
  async getSingerSongs(
    singerMid: string,
    options: PageOptions & {order?: 'hot' | 'latest'} = {},
  ): Promise<{total: number; songs: QQMusicSong[]}> {
    const page = Math.max(1, options.page ?? 1)
    const limit = Math.min(100, Math.max(1, options.limit ?? 30))
    const data = asObject(
      await this.cgi({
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

  /* --------------------------- playlist -------------------------- */

  /**
   * Extract the playlist (diss) id from a share URL such as
   * `https://y.qq.com/n/ryqq/playlist/8322198410`,
   * `https://i.y.qq.com/...?id=8322198410` or `?disstid=8322198410`.
   */
  static parsePlaylistId(source: string): string | null {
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
  async getPlaylistDetail(input: string | number, options: PageOptions = {}): Promise<QQMusicPlaylistDetail> {
    const disstid = QQMusicClient.parsePlaylistId(String(input))
    if (!disstid) throw new QQMusicApiError(-1, `cannot parse a playlist id from: ${input}`)
    const page = Math.max(1, options.page ?? 1)
    const limit = Math.min(100, Math.max(1, options.limit ?? 100))
    const data = asObject(
      await this.cgi({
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
   * Watch a playlist for changes on a fixed interval — the entry point for
   * the "playlist auto refresh" feature. Returns a handle to stop or to
   * force a refresh immediately.
   */
  watchPlaylist(input: string | number, options: PlaylistWatchOptions = {}): PlaylistWatcherHandle {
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
          const detail = await this.getPlaylistDetail(input, {limit})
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

  /* --------------------------- internals ------------------------- */

  /** Single module call through musicu.fcg with the current credential. */
  private async cgi(call: CgiCall): Promise<unknown> {
    return musicuCall(call, {credential: this.credential, timeoutMs: this.timeoutMs, fetchImpl: this.fetchImpl})
  }
}

/* ------------------------------------------------------------------ */
/* Batch helper                                                       */
/* ------------------------------------------------------------------ */

/** Batch variant of `musicuRequest` exposed for advanced callers. */
export async function batchMusicuCalls(calls: CgiCall[], options: {credential?: QQMusicCredential | null} = {}) {
  return musicuRequest(calls, {credential: options.credential ?? null})
}

function cookieHeaderFor(credential: QQMusicCredential): string {
  return credentialToCookieHeader(credential)
}

function hash33ForCookie(musickey: string): number {
  return hash33(musickey, 5381)
}

function sizeKeyForQuality(quality: QQMusicPlayQuality): string | null {
  switch (quality) {
    case 'm4a':
      return 'size_96aac'
    case '128':
      return 'size_128mp3'
    case '320':
      return 'size_320mp3'
    case 'flac':
      return 'size_flac'
    default:
      return null
  }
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

export {QQMusicQrLogin, QQMusicApiError}
export type {QQMusicQrCode, QQMusicQrResult, QrLoginWaitOptions}
