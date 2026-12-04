import { meetsMembership, type Membership } from '../music/membership'
import type { Playback, QualityOffers } from '../music/model'
import { compareAudioQuality, qualityFromBitrate, reachableOffers, type AudioQuality, type QualityOffer, type QualityRequest } from '../music/quality'
import { cdnUrl, count, songId, text, NETEASE } from './catalog'
import { NeteaseApiError, record, records, type NeteaseRequest } from './http'
import { NETEASE_QUALITY_TIERS } from './tiers'

const levelQuality: Readonly<Record<string, AudioQuality>> = {
  standard: 'standard',
  higher: 'standard',
  exhigh: 'high',
  lossless: 'lossless',
  hires: 'hires',
  jymaster: 'master',
  jyeffect: 'atmos',
  vivid: 'atmos',
  sky: 'atmos',
}

const levelFor = {
  standard: 'standard', high: 'exhigh', lossless: 'lossless',
  hires: 'hires', master: 'jymaster', atmos: 'sky',
} as const

const fileKeys = {
  standard: 'l', high: 'h', lossless: 'sq',
  hires: 'hr', master: null, atmos: null,
} as const

function qualityOf(value: unknown): AudioQuality | null {
  return typeof value === 'string' && Object.hasOwn(levelQuality, value) ? levelQuality[value]! : null
}

export async function neteaseQualities(
  request: NeteaseRequest,
  id: string,
  listener: Promise<Membership>,
  masterStream?: Promise<Awaited<ReturnType<typeof stream>>>,
): Promise<QualityOffers> {
  const numericId = songId(id)
  const [payload, accountMembership] = await Promise.all([
    request('v3/song/detail', { c: JSON.stringify([{ id: numericId }]) }),
    listener,
  ])
  const song = records(payload.songs).find(song => Number(song.id) === numericId)
  const privilege = records(payload.privileges).find(row => Number(row.id) === numericId) ?? record(song?.privilege)
  const membership = song?.fee === 1 || privilege.fee === 1 ? 'vip' : 'free'
  const ceilings = [qualityOf(privilege.maxBrLevel), qualityOf(privilege.playMaxBrLevel)]
    .filter(level => level !== null)
  const authorized = qualityOf(privilege.plLevel) ?? qualityFromBitrate(Number(privilege.pl) / 1000)
  const allowed = typeof privilege.st !== 'number' || privilege.st >= 0
  const offers = await Promise.all(NETEASE_QUALITY_TIERS.map(async (tier): Promise<QualityOffer> => {
    const key = fileKeys[tier.quality]
    const file = record(key ? song?.[key] : undefined)
    const size = count(file.size)
    const bitrate = count(file.br)
    const hasFile = (size ?? 0) > 0 || (bitrate ?? 0) > 0
    const available = hasFile || ceilings.includes(tier.quality) || authorized === tier.quality
    const reachable = allowed && available && authorized !== null && (
      tier.quality === authorized || (
        tier.quality !== 'atmos' && compareAudioQuality(tier.quality, authorized) <= 0
      )
    )
    // Song detail can omit the master even when the player endpoint serves it.
    if (tier.quality === 'master' && !reachable && (masterStream || meetsMembership(accountMembership, tier.membership))) {
      const file = await (masterStream ?? stream(request, numericId, 'master')).catch(() => null)
      if (file?.delivered === 'master') {
        return {
          ...tier,
          bitrateKbps: file.bitrateKbps,
          format: file.format,
          available: true,
          reachable: true,
          declaredBytes: file.size || null,
        }
      }
    }
    const knownMissing = tier.quality !== 'master' && tier.quality !== 'atmos'
      && ceilings.length > 0 && ceilings.every(level => compareAudioQuality(level, tier.quality) < 0)
    return {
      ...tier,
      bitrateKbps: bitrate ? Math.round(bitrate / 1000) : tier.bitrateKbps,
      membership: membership === 'vip' && tier.membership === 'free' ? 'vip' : tier.membership,
      available,
      reachable,
      declaredBytes: available ? (size || null) : (size ?? (knownMissing ? 0 : null)),
    }
  }))
  return { provider: NETEASE, songId: id, offers, membership, best: reachableOffers(offers)[0]?.quality ?? null, accountMembership }
}

async function stream(
  request: NeteaseRequest,
  numericId: number,
  quality: AudioQuality,
) {
  const data = { ids: JSON.stringify([numericId]) }
  try {
    const payload = quality === 'low'
      ? await request('song/enhance/player/url', { ...data, br: 96_000 })
      : await request('song/enhance/player/url/v1', {
          ...data,
          level: levelFor[quality],
          encodeType: 'flac',
          ...(quality === 'atmos' ? { immerseType: 'c51' } : {}),
        })
    const row = records(payload.data).find(row => Number(row.id) === numericId)
    if (!row || (row.code !== undefined && row.code !== 200) || row.freeTrialInfo)
      return null
    const url = cdnUrl(row.url)
    if (!url)
      return null
    const bitrate = count(row.br)
    const bitrateKbps = bitrate ? Math.round(bitrate / 1000) : null
    const format = text(row.type)?.toLowerCase() ?? null
    const delivered = qualityOf(row.level) ?? (format === 'flac' ? 'lossless' : qualityFromBitrate(bitrateKbps ?? 0))
    return delivered ? { url, delivered, format, bitrateKbps, size: count(row.size) } : null
  }
  catch (error) {
    if (error instanceof NeteaseApiError && [301, 401, 403, 404].includes(error.code))
      return null
    throw error
  }
}

export async function playNetease(
  request: NeteaseRequest,
  id: string,
  quality: QualityRequest = 'auto',
  listener: Promise<Membership>,
): Promise<Playback | null> {
  const numericId = songId(id)
  const desired = quality === 'auto' ? 'master' : quality
  const primary = stream(request, numericId, desired)
  const menu = neteaseQualities(request, id, listener, desired === 'master' ? primary : undefined).catch(() => null)
  const [first, details] = await Promise.all([primary, menu])
  function acceptable(candidate: Awaited<ReturnType<typeof stream>>) {
    if (!candidate || (quality === 'auto' && candidate.delivered === 'atmos'))
      return null
    const withinTarget = compareAudioQuality(candidate.delivered, desired) <= 0
    return withinTarget || (desired === 'low' && candidate.delivered === 'standard') ? candidate : null
  }
  const candidates = [...(details?.offers ?? [])]
  const lower = reachableOffers(candidates)
    .find(offer => compareAudioQuality(offer.quality, desired) < 0 && offer.quality !== 'atmos')?.quality ?? 'standard'
  const file = acceptable(first) ?? (lower !== desired ? acceptable(await stream(request, numericId, lower)) : null)
  if (!file)
    return null

  const declared = candidates.find(offer => offer.quality === file.delivered)
  const tier = declared ?? NETEASE_QUALITY_TIERS.find(offer => offer.quality === file.delivered) ?? {
    id: 'low', quality: 'low', label: '流畅', membership: details?.membership ?? 'free',
  } as const
  const actual: QualityOffer = {
    ...tier,
    bitrateKbps: file.bitrateKbps,
    format: file.format,
    available: true,
    reachable: true,
    declaredBytes: file.size || declared?.declaredBytes || null,
  }
  const offers = [...candidates.filter(offer => offer.quality !== file.delivered), actual]
    .sort((left, right) => compareAudioQuality(right.quality, left.quality))
  const requested = offers.find(offer => offer.quality === quality)
  let shortfall: Playback['shortfall'] = null
  if (quality !== 'auto' && compareAudioQuality(file.delivered, quality) < 0) {
    if (requested?.available && details && !meetsMembership(details.accountMembership, requested.membership))
      shortfall = 'account'
    else if (requested?.declaredBytes === 0)
      shortfall = 'library'
  }
  return {
    provider: NETEASE,
    songId: id,
    url: file.url,
    quality,
    target: quality === 'auto' || (quality === 'low' && file.delivered === 'standard') ? file.delivered : quality,
    delivered: file.delivered,
    shortfall,
    deliveredTierId: actual.id,
    bitrateKbps: file.bitrateKbps,
    format: file.format,
    available: [...new Set(reachableOffers(offers).map(offer => offer.quality))],
    tiers: offers,
  }
}
