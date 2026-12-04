/**
 * Playable stream URLs via QQ's vkey endpoints.
 *
 * Two channels exist, and which one is used decides *how high the ladder goes*:
 *
 * - `music.vkey.GetVkey / UrlGetVkey` — the channel QQ's own clients use. It is
 *   the only one that signs the extended tiers (Hi-Res, the tape master, the
 *   spatial mixes) for a super-member account, which is why it is tried first.
 * - `vkey.GetVkeyServer / CgiGetVkey` — the older web channel. It still serves
 *   the base rungs, so it stays as the fallback.
 *
 * The two disagree on the filename they expect, and getting that wrong is
 * silent: upstream answers with an empty `purl` that looks exactly like "your
 * plan cannot stream this". The client channel wants the media mid twice
 * (`M500<mid><mid>.mp3`), the web channel accepts it once.
 */

import { cgi, type QQRequestContext } from '../http'
import {
  QUALITY_FILE_FORMAT,
  QUALITY_ORDER,
  QUALITY_TIERS,
  type QQMusicPlayInfo,
  type QQMusicPlayOption,
  type QQMusicPlayQuality,
} from '../types'
import { asArray, asNumber, asObject, asString, createGuid } from '../util'
import {
  AUTO_QUALITY,
  autoOffer,
  planAudioQuality,
  reachableOffers,
  type AudioQuality,
  type QualityOffer,
  type QualityRequest,
} from '../../../packages/providers/src/music/quality'

/** One filename the vkey call asks for, paired with the tier it stands for. */
interface VkeyRequest {
  mid: string
  quality: QQMusicPlayQuality
  filename: string
}

/** One `midurlinfo` entry, narrowed to the fields this module reads. */
interface VkeyEntry {
  songmid: string | null
  filename: string | null
  /** Absolute or sip-relative media path; empty when the tier was refused. */
  purl: string | null
  /** Upstream authorization code: 0 on success, 104003 when the plan lacks it. */
  result: number | null
  /** Declared file size in bytes, when upstream echoes one. */
  size: number | null
}

interface VkeyResponse {
  sip: string[]
  entries: VkeyEntry[]
}

/**
 * The `comm` envelope the client channel expects.
 *
 * QQ's own players authenticate the common parameters, not just the cookies:
 * `qq` carries the music id and `authst` the session key. Without those the
 * client channel answers as an anonymous caller and signs only the base rungs —
 * which looks exactly like "your plan cannot stream this". The static fields are
 * the PC flavor of the same envelope; the credential fields are merged in per
 * request by {@link clientComm}.
 */
const CLIENT_COMM: Record<string, unknown> = {
  ct: 19,
  cv: 2276,
  tmeAppID: 'qqmusic',
  _channelid: '20',
  patch: '118',
}

/** The client `comm`, with the account's own identity merged in. */
function clientComm(ctx: QQRequestContext): Record<string, unknown> {
  const credential = ctx.credential
  if (!credential?.uin || !credential.musickey)
    return CLIENT_COMM
  return {
    ...CLIENT_COMM,
    qq: credential.uin,
    authst: credential.musickey,
    tmeLoginType: String(credential.loginType ?? 2),
  }
}

/**
 * Builds the filename one channel expects for a tier.
 *
 * QQ's published formula is `<prefix><media mid><media mid><ext>` — the media
 * mid repeated, which is what its own clients send. The legacy web channel
 * accepts it once. Getting this shape wrong is silent: upstream answers with an
 * empty `purl` that is indistinguishable from "your plan cannot stream this".
 */
function filenameFor(
  channel: 'client' | 'web',
  quality: QQMusicPlayQuality,
  mediaMid: string,
): string {
  const format = QUALITY_FILE_FORMAT[quality]
  return channel === 'client'
    ? `${format.prefix}${mediaMid}${mediaMid}${format.ext}`
    : `${format.prefix}${mediaMid}${format.ext}`
}

function readEntry(value: unknown): VkeyEntry {
  const record = asObject(value)
  return {
    songmid: asString(record.songmid),
    filename: asString(record.filename),
    // The web channel reports `purl`; the client channel reports `wifiurl` for
    // the same field, and only the web one reliably echoes `filename`.
    purl: asString(record.purl) || asString(record.wifiurl) || null,
    result: asNumber(record.result),
    size: asNumber(record.size),
  }
}

/** Calls one vkey channel; throws when upstream rejects the request itself. */
async function requestChannel(
  ctx: QQRequestContext,
  channel: 'client' | 'web',
  requests: VkeyRequest[],
  guid: string,
): Promise<VkeyResponse> {
  const uin = ctx.credential?.uin ?? '0'
  const param: Record<string, unknown> = {
    guid,
    songmid: requests.map(entry => entry.mid),
    songtype: requests.map(() => 0),
    uin,
    loginflag: 1,
    platform: '20',
    filename: requests.map(entry => entry.filename),
  }
  // `ctx=0` marks this as a plain playback resolve on the client channel.
  if (channel === 'client')
    param.ctx = 0

  const data = asObject(
    await cgi(
      ctx,
      channel === 'client'
        ? { module: 'music.vkey.GetVkey', method: 'UrlGetVkey', param }
        : { module: 'vkey.GetVkeyServer', method: 'CgiGetVkey', param },
      channel === 'client' ? clientComm(ctx) : undefined,
    ),
  )
  return {
    sip: asArray(data.sip)
      .map(entry => asString(entry))
      .filter((entry): entry is string => entry !== null),
    entries: asArray(data.midurlinfo).map(readEntry),
  }
}

/**
 * Pairs the request list with the response entries.
 *
 * The pairing is by `filename` whenever upstream echoes it, because pairing by
 * position would hand back the wrong tier — a lossless url for a standard
 * request — the moment an entry is reordered or skipped. The client channel
 * often omits `filename`, so the fallback groups by `songmid` and then pairs by
 * position *inside that song*, which stays correct for the multi-tier probe.
 */
function pairEntries(requests: VkeyRequest[], response: VkeyResponse): (VkeyEntry | null)[] {
  const byFilename = new Map<string, VkeyEntry>()
  for (const entry of response.entries) {
    if (entry.filename)
      byFilename.set(entry.filename, entry)
  }
  if (byFilename.size > 0)
    return requests.map(request => byFilename.get(request.filename) ?? null)

  const bySong = new Map<string, VkeyEntry[]>()
  for (const entry of response.entries) {
    if (!entry.songmid)
      continue
    const bucket = bySong.get(entry.songmid)
    if (bucket)
      bucket.push(entry)
    else
      bySong.set(entry.songmid, [entry])
  }
  const cursor = new Map<string, number>()
  return requests.map((request) => {
    const index = cursor.get(request.mid) ?? 0
    cursor.set(request.mid, index + 1)
    return bySong.get(request.mid)?.[index] ?? null
  })
}

/** Builds the request list for one channel. */
function buildRequests(
  channel: 'client' | 'web',
  songmids: string[],
  qualities: readonly QQMusicPlayQuality[],
  mediaMids?: Record<string, string>,
): VkeyRequest[] {
  const requests: VkeyRequest[] = []
  for (const mid of songmids) {
    const mediaMid = mediaMids?.[mid] ?? mid
    for (const quality of qualities)
      requests.push({ mid, quality, filename: filenameFor(channel, quality, mediaMid) })
  }
  return requests
}

async function signedPlayInfos(
  ctx: QQRequestContext,
  channel: 'client' | 'web',
  requests: VkeyRequest[],
  guid: string,
): Promise<QQMusicPlayInfo[]> {
  const response = await requestChannel(ctx, channel, requests, guid)
  const paired = pairEntries(requests, response)
  const prefix = response.sip[0] ?? 'http://ws.stream.qqmusic.qq.com/'
  return requests.map((request, index) => {
    const entry = paired[index]
    const purl = entry?.result == null || entry.result === 0 ? entry?.purl : null
    return {
      songmid: request.mid,
      url: purl ? (purl.startsWith('http') ? purl : `${prefix}${purl}`) : null,
      quality: request.quality,
      size: entry?.size ?? null,
      result: entry?.result ?? null,
    }
  })
}

/**
 * Resolves one tier for many songs.
 *
 * `qualities` may hold several tiers for the same song: the endpoint returns one
 * `midurlinfo` entry per requested filename, so a caller can probe the whole
 * ladder at once instead of discovering it by failing. Entries come back in
 * request order.
 *
 * The client channel is tried first; a response it cannot pair back to our own
 * filenames — or one that signs nothing at all — is not a refusal from the
 * platform, only a shape mismatch, so the legacy channel gets a turn before the
 * caller is told the song is unplayable.
 */
export async function getQualities(
  ctx: QQRequestContext,
  songmids: string[],
  qualities: readonly QQMusicPlayQuality[],
  /** Optional media_mid per songmid, used to build vkey filenames. */
  mediaMids?: Record<string, string>,
): Promise<QQMusicPlayInfo[]> {
  if (songmids.length === 0 || qualities.length === 0)
    return []
  const guid = createGuid()

  const client = await signedPlayInfos(ctx, 'client', buildRequests('client', songmids, qualities, mediaMids), guid)
    .catch(() => [])
  if (!client.some(info => info.url))
    return signedPlayInfos(ctx, 'web', buildRequests('web', songmids, qualities, mediaMids), guid)
  if (!ctx.credential?.uin || !ctx.credential.musickey)
    return client

  // A signed standard URL does not answer whether this account can stream the
  // paid tiers of this song. Check unsigned web-supported tiers individually.
  const pending = buildRequests('web', songmids, qualities, mediaMids).flatMap((request, index) => (
    (request.quality === '320' || request.quality === 'flac') && !client[index]?.url ? [{ request, index }] : []
  ))
  if (pending.length === 0)
    return client
  const web = await signedPlayInfos(ctx, 'web', pending.map(entry => entry.request), guid).catch(() => [])
  pending.forEach(({ index }, position) => {
    const verified = web[position]
    if (verified?.url)
      client[index] = verified
  })
  return client
}

export async function getPlayInfos(
  ctx: QQRequestContext,
  songmids: string[],
  quality: QQMusicPlayQuality = '128',
  /** Optional media_mid per songmid, used to build vkey filenames. */
  mediaMids?: Record<string, string>,
): Promise<QQMusicPlayInfo[]> {
  return getQualities(ctx, songmids, [quality], mediaMids)
}

/**
 * Probes every tier for one song, best first.
 *
 * This is how the host learns whether an account may stream the top of the
 * ladder: a tier the account cannot reach comes back with a null url, and the
 * caller plans its attempts from the result instead of guessing.
 */
export async function getPlayOptions(
  ctx: QQRequestContext,
  songmid: string,
  mediaMid?: string,
): Promise<QQMusicPlayOption[]> {
  const infos = await getQualities(
    ctx,
    [songmid],
    QUALITY_ORDER,
    mediaMid ? { [songmid]: mediaMid } : undefined,
  )
  return infos.map(info => ({ quality: info.quality, url: info.url, size: info.size, result: info.result }))
}

/** Resolve a single play URL (null when unavailable). */
export async function getPlayUrl(
  ctx: QQRequestContext,
  songmid: string,
  quality: QQMusicPlayQuality = '128',
): Promise<string | null> {
  const [info] = await getPlayInfos(ctx, [songmid], quality)
  return info?.url ?? null
}

/**
 * Merges the size tables two endpoints report, newest source winning.
 *
 * Returns `undefined` when neither reported anything, which is materially
 * different from an empty table: an empty table says "this master carries no
 * tiers", while `undefined` says "nobody told us" and leaves the vkey probe as
 * the only evidence. Collapsing the two would lock every row in the picker.
 */
export function mergeDeclaredSizes(
  ...tables: (Record<string, number | null> | undefined)[]
): Record<string, number | null> | undefined {
  const merged: Record<string, number | null> = {}
  for (const table of tables) {
    if (!table)
      continue
    for (const [tier, size] of Object.entries(table))
      if (size !== null && size !== undefined) merged[tier] = size
  }
  return Object.keys(merged).length > 0 ? merged : undefined
}

/**
 * The full quality menu for one song.
 *
 * Two separate questions are answered here, because conflating them is what
 * makes a quality picker lie:
 *
 * - **available** — does this track's master carry the tier at all? Read from
 *   the size fields the song detail and file table report (`size_flac`,
 *   `size_hires`, `size_new[0]`, …). A track without an SQ master can never be
 *   played losslessly, whatever the listener pays for.
 * - **reachable** — may *this* account stream it? The vkey probe is the
 *   authority: the endpoint only signs a url for a tier the account is entitled
 *   to, so a null url is the platform refusing, not a guess. The plan is
 *   deliberately *not* used to overrule it — an account can hold a plan the
 *   user-info payload reports in a shape we do not recognise, and blocking a
 *   tier the platform would have served is worse than a badge being wrong.
 *
 * A declared size of 0 outranks a signed url, and that ordering is the whole
 * point of this function: the vkey answers what the *plan* may stream, not what
 * the master actually holds, so it happily signs the tape master for a track
 * whose file table reports none. Trusting the signature there started playback
 * on a dead url and made the engine walk the ladder afterwards — which cost the
 * opening seconds of the song. `available` is the track's own ceiling, so the
 * intersection below is "the best file this song has that this account can hear",
 * decided before anything is attached.
 *
 * `membership` on each offer is the platform's own gate, so a locked row can
 * say *which* plan it needs instead of just being greyed out.
 */
export function qualityOffers(
  options: readonly QQMusicPlayOption[],
  sizes?: Record<string, number | null>,
): QualityOffer[] {
  return QUALITY_TIERS.map((tier) => {
    const option = options.find(entry => entry.quality === tier.id)
    const size = sizes?.[tier.id] ?? null
    const served = typeof option?.url === 'string' && option.url.length > 0
    // Three states, three meanings: a positive number is the master's file, `0`
    // is the platform saying this master has none, and `null` is "nobody told
    // us" — which must never be read as absence. A signed url is evidence of
    // entitlement only, so it can vouch for an unreported tier but never
    // overrule a reported zero.
    const listed = size !== null && size > 0
    const carried = listed || (served && size === null)
    return {
      ...tier,
      available: carried,
      // Playable means both halves line up: the file exists and the account may
      // stream it. A row that fails either is a lock, not a choice.
      reachable: served && carried,
      // Kept three-state so a picker can say "unknown" instead of claiming the
      // song has no such master when the platform simply never answered.
      declaredBytes: size,
    }
  })
}

/** The one rung a request resolves to, with the url that plays it. */
export interface ChosenStream {
  /** Rung the request resolved to: the ceiling for `auto`, else the request. */
  target: AudioQuality
  /** The tier this stream comes from. */
  offer: QualityOffer
  /** The signed url for it. */
  url: string
}

/**
 * Picks the single rung to play for a request, before anything is attached.
 *
 * `offers` already holds both answers — which tiers the master carries and which
 * ones the probe signed for this account — so the reachable list *is* "the best
 * file of this song that this listener can hear", best first. `auto` takes the
 * top of it (skipping the spatial mix, which is a different mix rather than a
 * better file); an explicit pick starts at its own rung and walks outward, so a
 * request the plan cannot meet still plays the best rung it can.
 *
 * Resolving to a concrete rung here is what keeps playback from starting on a
 * tier that turns out to have no file. The engine's descent stays as the safety
 * net for a file table that lies, but it is no longer the normal path — which is
 * what used to eat the opening of a track while the ladder walked down.
 *
 * Null when this track has nothing playable at all.
 */
export function chooseStream(
  offers: readonly QualityOffer[],
  options: readonly QQMusicPlayOption[],
  requested: QualityRequest,
): ChosenStream | null {
  const reachable = reachableOffers(offers)
  if (reachable.length === 0)
    return null

  // `auto` follows the platform's own ceiling, and that ceiling is stereo: a
  // spatial render is a different mix, not a better file, and following the
  // platform must never silently switch a listener into surround. A track whose
  // only file is the spatial mix has nothing `auto` may play.
  const target: AudioQuality | null = requested === AUTO_QUALITY
    ? (autoOffer(offers)?.quality ?? null)
    : requested
  if (!target)
    return null

  const playable = new Set(reachable.map(offer => offer.quality))
  for (const rung of planAudioQuality(target, [...playable])) {
    // One rung maps onto exactly one native tier now, so the offer's own id is
    // the filename to play — no second lookup that could disagree with the menu.
    const offer = reachable.find(entry => entry.quality === rung)
    if (!offer)
      continue
    const option = options.find(entry => entry.quality === offer.id)
    if (!option?.url)
      continue
    return { target, offer, url: option.url }
  }
  return null
}

export { QUALITY_FILE_FORMAT }
