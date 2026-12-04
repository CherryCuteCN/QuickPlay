/**
 * QQ Music client.
 *
 * Facade over the endpoint modules in `./api` and the login helpers in
 * `./auth`. Requests should run in a Node-like context (Electron main
 * process or a server runtime) — browsers block these hosts by CORS.
 */

import * as play from './api/play'
import * as lists from './api/playlist'
import * as searchApi from './api/search'
import * as singerApi from './api/singer'
import * as songApi from './api/song'
import { hookOf } from './api/highlight'
import { fetchAccountSubscription } from './api/user'
import type { PageOptions, PlaylistWatcherHandle, PlaylistWatchOptions } from './api/options'
import { QQMusicQrLogin } from './auth'
import * as session from './auth/session'
import type { QQMusicCredential } from './credential'
import type { QQRequestContext } from './http'
import { FREE_SUBSCRIPTION, type AccountSubscription } from '../../packages/providers/src/music/account'
import type { Membership } from '../../packages/providers/src/music/membership'
import type { Highlight } from '../../packages/providers/src/music/model'
import type { QualityOffer } from '../../packages/providers/src/music/quality'
import type {
  QQMusicLyric,
  QQMusicPlayInfo,
  QQMusicPlayOption,
  QQMusicPlayQuality,
  QQMusicPlaylistDetail,
  QQMusicSearchResult,
  QQMusicSearchType,
  QQMusicSingerDetail,
  QQMusicSong,
} from './types'

export type {PageOptions, PlaylistWatcherHandle, PlaylistWatchOptions}
export {batchMusicuCalls} from './http'

/**
 * How long an account's plan is reused before asking upstream again.
 *
 * Playback and the quality menu read the plan per track, so this window is what
 * keeps that from becoming a request per row — and it is generous because a plan
 * changes on renewal or re-login, both hours apart. It only ever over-reports: a
 * plan that expires inside the window still fails the vkey probe, which is the
 * check that decides what plays.
 *
 * The settings row bypasses this entirely with `refresh: true`, because entering
 * that page is the listener asking to see the current state.
 */
const MEMBERSHIP_TTL_MS = 10 * 60_000

export interface QQMusicClientOptions {
  /** Initial credential; can be swapped later via `setCredential`. */
  credential?: QQMusicCredential | null
  /** Per-request timeout in ms (default 15000). */
  timeoutMs?: number
  /** Injectable fetch implementation (mainly for tests). */
  fetchImpl?: typeof fetch
}

export class QQMusicClient {
  private credential: QQMusicCredential | null
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch | undefined
  /** Cached plan lookup; a membership only changes on re-login or renewal. */
  private plan: { uin: string, subscription: AccountSubscription, at: number } | null = null

  constructor(options: QQMusicClientOptions = {}) {
    this.credential = options.credential ?? null
    this.timeoutMs = options.timeoutMs ?? 15000
    this.fetchImpl = options.fetchImpl
  }

  /**
   * Request context for the endpoint modules.
   *
   * Public so adapters that wrap this client (the catalog source) reuse the
   * same credential and timeout instead of building a second one.
   */
  context(): QQRequestContext {
    return {credential: this.credential, timeoutMs: this.timeoutMs, fetchImpl: this.fetchImpl}
  }

  getCredential(): QQMusicCredential | null {
    return this.credential
  }

  setCredential(credential: QQMusicCredential | null): void {
    this.credential = credential
    // A different account means a different plan; a refreshed key for the same
    // account keeps the cached answer.
    if (this.plan && this.plan.uin !== (credential?.uin ?? ''))
      this.plan = null
  }

  isLogin(): boolean {
    return Boolean(this.credential?.uin && this.credential?.musickey)
  }

  /** Start a QR login session (QQ connect). */
  createQrLogin(): QQMusicQrLogin {
    return new QQMusicQrLogin({timeoutMs: this.timeoutMs, fetchImpl: this.fetchImpl})
  }

  /** Check whether the current credential is still accepted upstream. */
  async checkCredential(): Promise<boolean> {
    return session.checkCredential(this.context())
  }

  /**
   * Best-effort credential refresh through `music.login.LoginServer.Login`.
   * Throws when the upstream rejects the refresh (caller should re-login).
   */
  async refreshCredential(): Promise<QQMusicCredential> {
    const next = await session.refreshCredential(this.context())
    this.credential = next
    return this.credential
  }

  /**
   * Search songs / singers / albums / MVs / playlists.
   *
   * All five tabs go through `music.search.SearchCgiService` on `musicu.fcg`.
   * The retired `client_search_cp` fcgi endpoint is no longer called: it answers
   * HTTP 500 with an empty body. None of these need a login session.
   */
  async search(
    keyword: string,
    type: QQMusicSearchType = 'song',
    options: PageOptions = {},
  ): Promise<QQMusicSearchResult> {
    return searchApi.search(this.context(), keyword, type, options)
  }

  /** Convenience helper returning only the songs of a search. */
  async searchSongs(keyword: string, options: PageOptions = {}): Promise<{total: number; songs: QQMusicSong[]}> {
    return searchApi.searchSongs(this.context(), keyword, options)
  }

  /** Search suggestions for the given keyword (smartbox). */
  async suggest(keyword: string): Promise<{songs: string[]; singers: string[]}> {
    return searchApi.suggest(this.context(), keyword)
  }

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
    return play.getPlayInfos(this.context(), songmids, quality, mediaMids)
  }

  /** Resolve a single play URL (null when unavailable). */
  async getPlayUrl(songmid: string, quality: QQMusicPlayQuality = '128'): Promise<string | null> {
    return play.getPlayUrl(this.context(), songmid, quality)
  }

  /**
   * Probe every tier for one song in a single request, best first.
   *
   * A tier the account cannot reach comes back with a null url, which is how
   * callers learn what is actually available instead of guessing from the
   * membership flag.
   */
  async getPlayOptions(songmid: string, mediaMid?: string): Promise<QQMusicPlayOption[]> {
    return play.getPlayOptions(this.context(), songmid, mediaMid)
  }

/**
 * The signed-in account's plan, its end date, and whether it renews.
 *
 * Cached for {@link MEMBERSHIP_TTL_MS} because every playback and every
 * quality menu would otherwise pay for the same round trip, and none of it
 * changes mid-session except on renewal or re-login.
 *
 * Only a successful lookup is cached. A failed one must not be remembered: a
 * transient network error would otherwise pin the account to `free` for the
 * whole window, which is indistinguishable from a plan that was never bought.
 *
 * `refresh` bypasses the cache for a caller that cannot wait out the window —
 * the settings row, after the listener renews or cancels a plan upstream.
 */
async getAccount(refresh = false): Promise<AccountSubscription> {
  const uin = this.credential?.uin ?? ''
  if (!uin)
    return FREE_SUBSCRIPTION
  const now = Date.now()
  if (!refresh && this.plan && this.plan.uin === uin && now - this.plan.at < MEMBERSHIP_TTL_MS)
    return this.plan.subscription
  try {
    const subscription = await fetchAccountSubscription(this.context())
    this.plan = { uin, subscription, at: now }
    return subscription
  }
  catch {
    // Serve a stale answer rather than downgrade the listener to `free`.
    return this.plan?.uin === uin ? this.plan.subscription : FREE_SUBSCRIPTION
  }
}

  /** The account's plan alone, for callers that only badge a tier. */
  async getMembership(): Promise<Membership> {
    return (await this.getAccount()).membership
  }

  /**
   * The full quality menu for one song: every QQ tier, whether this master
   * carries it, and whether this account may stream it.
   *
   * The file table is merged over the song detail because only the former
   * reports the modern-quality slots — without it a hi-res master would look
   * like a tier this track simply does not have.
   */
  async getQualities(songmid: string): Promise<QualityOffer[]> {
    const [detail, file] = await Promise.all([
      this.getSongInfo(songmid).catch(() => null),
      this.getTrackFile(songmid).catch(() => null),
    ])
    const mediaMid = detail?.mediaMid ?? file?.mediaMid ?? undefined
    const options = await this.getPlayOptions(songmid, mediaMid).catch(() => [])
    return play.qualityOffers(options, play.mergeDeclaredSizes(detail?.sizes, file?.sizes))
  }

  async getSongInfo(songmid: string): Promise<QQMusicSong | null> {
    return songApi.getSongInfo(this.context(), songmid)
  }

  /**
   * The audio file table for one song: media mid plus the declared size of
   * every tier, including the modern-quality slots (`size_new[n]`) that hold the
   * master and the spatial mixes.
   *
   * Song detail alone does not carry those fields, so anything that decides
   * "does this track have a hi-res master" has to ask here — otherwise every
   * super-member tier reads as a missing file.
   */
  async getTrackFile(songmid: string): Promise<{ mediaMid: string | null, sizes: Partial<Record<QQMusicPlayQuality, number | null>> } | null> {
    return songApi.getTrackFile(this.context(), songmid)
  }

  /**
   * Lyric for a song. `lines` are the original text plus the translation
   * (when QQ has a second language) aligned on the same timestamp, in seconds.
   */
  async getLyric(songmid: string): Promise<QQMusicLyric> {
    return songApi.getLyric(this.context(), songmid)
  }

  /**
   * Where the chorus starts on one track, in seconds.
   *
   * The platform's own position (`try_begin`) is authoritative when present; the
   * timed lyric track is the fallback. Both are fetched together so the rare
   * fallback case does not pay a second round trip.
   */
  async getHighlight(songmid: string): Promise<Highlight> {
    if (!songmid)
      return { provider: 'qqmusic', songId: songmid, highlight: null }
    const [song, lyric] = await Promise.all([
      this.getSongInfo(songmid).catch(() => null),
      this.getLyric(songmid).catch(() => null),
    ])
    return { provider: 'qqmusic', songId: songmid, highlight: hookOf(song, lyric) }
  }

  /** Singer basic info: name, avatar and introduction. */
  async getSingerInfo(singerMid: string): Promise<QQMusicSingerDetail> {
    return singerApi.getSingerInfo(this.context(), singerMid)
  }

  /** Singer song list (hot or latest order). */
  async getSingerSongs(
    singerMid: string,
    options: PageOptions & {order?: 'hot' | 'latest'} = {},
  ): Promise<{total: number; songs: QQMusicSong[]; hasMore: boolean}> {
    return singerApi.getSingerSongs(this.context(), singerMid, options)
  }

  /**
   * Extract the playlist (diss) id from a share URL such as
   * `https://y.qq.com/n/ryqq/playlist/8322198410`,
   * `https://i.y.qq.com/...?id=8322198410` or `?disstid=8322198410`.
   */
  static parsePlaylistId(source: string): string | null {
    return lists.parsePlaylistId(source)
  }

  /** Playlist detail (meta + songs). `input` accepts an id or a share URL. */
  async getPlaylistDetail(input: string | number, options: PageOptions = {}): Promise<QQMusicPlaylistDetail> {
    return lists.getPlaylistDetail(this.context(), input, options)
  }

  /**
   * Watch a playlist for changes on a fixed interval — the entry point for
   * the "playlist auto refresh" feature. Returns a handle to stop or to
   * force a refresh immediately.
   */
  watchPlaylist(input: string | number, options: PlaylistWatchOptions = {}): PlaylistWatcherHandle {
    return lists.watchPlaylist(() => this.context(), input, options)
  }
}
