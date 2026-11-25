/**
 * Playable stream URLs via `vkey.GetVkeyServer.CgiGetVkey`.
 *
 * Standard quality works without login; higher qualities need a plan. URLs
 * expire, so resolve them again before playing.
 *
 * The endpoint accepts several filenames in one call, which is what makes
 * {@link getPlayOptions} cheap: probing all four tiers for one song costs a
 * single request, so the caller learns exactly what the account can reach
 * instead of discovering it by failing.
 */

import { cgi, type QQRequestContext } from '../http'
import {
  QUALITY_FILE_FORMAT,
  QUALITY_ORDER,
  QUALITY_SPEC,
  QUALITY_TIERS,
  type QQMusicPlayInfo,
  type QQMusicPlayOption,
  type QQMusicPlayQuality,
} from '../types'
import { asArray, asNumber, asObject, asString, createGuid } from '../util'
import type { QualityOffer } from '../../music/quality'

/**
 * Resolves one tier for many songs in a single request.
 *
 * `qualities` may hold several tiers for the same song: the endpoint returns
 * one `midurlinfo` entry per requested filename, so a caller can probe the
 * whole ladder at once. Entries come back in request order.
 */
export async function getQualities(
  ctx: QQRequestContext,
  songmids: string[],
  qualities: readonly QQMusicPlayQuality[],
  /** Optional media_mid per songmid, used to build vkey filenames. */
  mediaMids?: Record<string, string>,
): Promise<QQMusicPlayInfo[]> {
  if (songmids.length === 0 || qualities.length === 0) return []
  const guid = createGuid()
  const uin = ctx.credential?.uin ?? '0'

  // One filename per (song, tier) pair, in the order the response follows.
  const requests: { mid: string; quality: QQMusicPlayQuality; filename: string }[] = []
  for (const mid of songmids) {
    for (const quality of qualities) {
      const spec = QUALITY_SPEC[quality]
      requests.push({
        mid,
        quality,
        filename: `${spec.prefix}${mediaMids?.[mid] ?? mid}${spec.ext}`,
      })
    }
  }

  const data = asObject(
    await cgi(ctx, {
      module: 'vkey.GetVkeyServer',
      method: 'CgiGetVkey',
      param: {
        guid,
        songmid: requests.map(entry => entry.mid),
        songtype: requests.map(() => 0),
        uin,
        loginflag: 1,
        platform: '20',
        filename: requests.map(entry => entry.filename),
      },
    }),
  )

  const sip = asArray(data.sip)
    .map(entry => asString(entry))
    .filter((entry): entry is string => entry !== null)
  const fallbackPrefix = sip[0] ?? 'http://ws.stream.qqmusic.qq.com/'

  // Match entries back by filename. Upstream echoes it, so this is the only
  // safe pairing: by-position would hand back the wrong tier — a lossless url
  // for a standard request — the moment an entry is reordered or skipped. The
  // positional fallback is for the older response shape that omits filenames
  // entirely, and is therefore only used when NO entry carries one.
  const entries = asArray(data.midurlinfo).map(entry => asObject(entry))
  const byFilename = new Map<string, Record<string, unknown>>()
  for (const record of entries) {
    const filename = asString(record.filename)
    if (filename)
      byFilename.set(filename, record)
  }
  const echoFilenames = byFilename.size > 0

  return requests.map((request, index) => {
    const record = byFilename.get(request.filename) ?? (echoFilenames ? {} : entries[index]) ?? {}
    const purl = asString(record.purl)
    const spec = QUALITY_SPEC[request.quality]
    return {
      songmid: request.mid,
      url: purl ? (purl.startsWith('http') ? purl : `${fallbackPrefix}${purl}`) : null,
      quality: request.quality,
      size: asNumber(record[spec.sizeKey]),
    }
  })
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
 * This is how the host learns whether an account may stream lossless: a tier
 * the account cannot reach comes back with a null url, and the caller plans
 * its attempts from the result instead of guessing.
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
  return infos.map(info => ({ quality: info.quality, url: info.url, size: info.size }))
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
 * The full quality menu for one song.
 *
 * Two separate questions are answered here, because conflating them is what
 * makes a quality picker lie:
 *
 * - **available** — does this track's master carry the tier at all? Read from
 *   the size fields the song detail reports (`size_flac`, `size_320mp3`, …).
 *   A track without an SQ master can never be played losslessly, whatever the
 *   listener pays for.
 * - **reachable** — may *this* account stream it? The vkey probe is the
 *   authority: the endpoint only signs a url for a tier the account is entitled
 *   to, so a null url is the platform refusing, not a guess. The plan is
 *   deliberately *not* used to overrule it — an account can hold a plan the
 *   user-info payload reports in a shape we do not recognise, and blocking a
 *   tier the platform would have served is worse than a badge being wrong.
 *
 * `membership` on each offer is the platform's own gate, so a locked row can
 * say *which* plan it needs instead of just being greyed out.
 */
export function qualityOffers(
  options: readonly QQMusicPlayOption[],
  sizes?: Record<string, number | null>,
): QualityOffer[] {
  return QUALITY_TIERS.map(tier => {
    const option = options.find(entry => entry.quality === tier.id)
    const size = sizes?.[tier.id] ?? null
    const served = typeof option?.url === 'string' && option.url.length > 0
    // A size field of 0 means the master is absent; a missing field means the
    // payload did not say, so the probe result is the only evidence we have.
    const listed = size !== null && size !== undefined ? size > 0 : true
    return {
      ...tier,
      available: served || listed,
      reachable: served,
    }
  })
}

export { QUALITY_FILE_FORMAT }
