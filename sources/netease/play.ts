import { meetsMembership, type Membership } from '../../packages/providers/src/music/membership'
import type { Playback, QualityOffers } from '../../packages/providers/src/music/model'
import { compareAudioQuality, qualityFromBitrate, reachableOffers, type AudioQuality, type QualityOffer, type QualityRequest } from '../../packages/providers/src/music/quality'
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

interface PlaybackRequests {
  web: NeteaseRequest
  desktop?: NeteaseRequest
  native?: NeteaseRequest
}

type NeteaseStream = NonNullable<Awaited<ReturnType<typeof readStream>>>

export async function neteaseQualities(
  requests: PlaybackRequests,
  id: string,
  listener: Promise<Membership>,
): Promise<QualityOffers> {
  return (await probeQualities(requests, id, listener)).menu
}

async function probeQualities(
  requests: PlaybackRequests,
  id: string,
  listener: Promise<Membership>,
  primary?: { quality: AudioQuality, stream: Promise<NeteaseStream | null> },
) {
  const numericId = songId(id)
  const [payload, accountMembership] = await Promise.all([
    requests.web('v3/song/detail', { c: JSON.stringify([{ id: numericId }]) }),
    listener,
  ])
  const song = records(payload.songs).find(song => Number(song.id) === numericId)
  const privilege = records(payload.privileges).find(row => Number(row.id) === numericId) ?? record(song?.privilege)
  const membership = song?.fee === 1 || privilege.fee === 1 ? 'vip' : 'free'
  const ceilings = [qualityOf(privilege.maxBrLevel), qualityOf(privilege.playMaxBrLevel)]
    .filter(level => level !== null)
  const authorized = qualityOf(privilege.plLevel) ?? qualityFromBitrate(Number(privilege.pl) / 1000)
  const allowed = typeof privilege.st !== 'number' || privilege.st >= 0
  const hasPayment = Number(privilege.payed) > 0
  const checkPurchase = Boolean(requests.desktop) && (hasPayment || Number(song?.fee) === 4 || Number(privilege.fee) === 4)
  const checked: AudioQuality[] = checkPurchase
    ? ['master', 'hires', 'lossless', 'high', 'atmos']
    : primary?.quality === 'master' || requests.desktop ? ['master'] : []
  // A paid track can still have different access at each quality. Verify each
  // elevated tier with the current session and keep the levels actually served.
  const probes = await Promise.all(checked.map(quality => (
    primary?.quality === quality ? primary.stream : stream(requests, numericId, quality)
  ).then(file => ({ quality, file })).catch(() => null)))
  const confirmed = probes.flatMap(probe => probe?.file ?? [])
  const offers = NETEASE_QUALITY_TIERS.map((tier): QualityOffer => {
    const key = fileKeys[tier.quality]
    const file = record(key ? song?.[key] : undefined)
    const size = count(file.size)
    const bitrate = count(file.br)
    const hasFile = (size ?? 0) > 0 || (bitrate ?? 0) > 0
    const available = hasFile || ceilings.includes(tier.quality) || authorized === tier.quality
    const playbackChecked = probes.some(probe => probe?.quality === tier.quality)
    const reachable = !playbackChecked && (!checkPurchase || !checked.includes(tier.quality)) && allowed && available && authorized !== null && (
      tier.quality === authorized || (
        tier.quality !== 'atmos' && compareAudioQuality(tier.quality, authorized) <= 0
      )
    )
    const verified = (checkPurchase || tier.quality === 'master') && confirmed.find(file => file.delivered === tier.quality)
    if (verified) {
      return {
        ...tier,
        bitrateKbps: verified.bitrateKbps,
        format: verified.format,
        membership: meetsMembership(accountMembership, tier.membership) ? tier.membership : 'free',
        available: true,
        reachable: true,
        declaredBytes: verified.size || size || null,
      }
    }
    const knownMissing = !playbackChecked && tier.quality !== 'master' && tier.quality !== 'atmos'
      && ceilings.length > 0 && ceilings.every(level => compareAudioQuality(level, tier.quality) < 0)
    return {
      ...tier,
      bitrateKbps: bitrate ? Math.round(bitrate / 1000) : tier.bitrateKbps,
      membership: membership === 'vip' && tier.membership === 'free' ? 'vip' : tier.membership,
      available,
      reachable,
      streamUnavailable: playbackChecked,
      declaredBytes: available ? (size || null) : (size ?? (knownMissing ? 0 : null)),
    }
  })
  const menu: QualityOffers = {
    provider: NETEASE, songId: id, offers, membership, best: reachableOffers(offers)[0]?.quality ?? null, accountMembership,
  }
  const purchaseStreams = checkPurchase ? confirmed.sort((left, right) => compareAudioQuality(right.delivered, left.delivered)) : []
  return { menu, purchaseStreams }
}

async function readStream(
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

async function legacyStream(requests: PlaybackRequests, numericId: number, quality: AudioQuality) {
  if (quality !== 'master' || !requests.desktop)
    return readStream(requests.web, numericId, quality)

  const desktop = await readStream(requests.desktop, numericId, quality).catch(() => null)
  if (desktop?.delivered === 'master')
    return desktop
  const web = await readStream(requests.web, numericId, quality).catch((error: unknown) => {
    if (desktop)
      return null
    throw error
  })
  return web ?? desktop
}

async function stream(requests: PlaybackRequests, numericId: number, quality: AudioQuality) {
  if (!requests.native || compareAudioQuality(quality, 'standard') <= 0)
    return legacyStream(requests, numericId, quality)

  const native = await readStream(requests.native, numericId, quality).catch(() => null)
  if (native?.delivered === quality)
    return native

  const legacy = await legacyStream(requests, numericId, quality).catch((error: unknown) => {
    if (!native)
      throw error
    return null
  })
  return native && (!legacy || compareAudioQuality(native.delivered, legacy.delivered) > 0) ? native : legacy
}

export async function playNetease(
  requests: PlaybackRequests,
  id: string,
  quality: QualityRequest = 'auto',
  listener: Promise<Membership>,
): Promise<Playback | null> {
  const numericId = songId(id)
  const desired = quality === 'auto' ? 'master' : quality
  const primary = stream(requests, numericId, desired)
  const probe = probeQualities(requests, id, listener, { quality: desired, stream: primary }).catch(() => null)
  const [first, result] = await Promise.all([primary, probe])
  const details = result?.menu
  const purchaseStreams = result?.purchaseStreams ?? []
  function acceptable(candidate: NeteaseStream | null) {
    if (!candidate || (quality === 'auto' && candidate.delivered === 'atmos'))
      return null
    const withinTarget = compareAudioQuality(candidate.delivered, desired) <= 0
    return withinTarget || (desired === 'low' && candidate.delivered === 'standard') ? candidate : null
  }
  const candidates = [...(details?.offers ?? [])]
  const lower = reachableOffers(candidates)
    .find(offer => compareAudioQuality(offer.quality, desired) < 0 && offer.quality !== 'atmos')?.quality ?? 'standard'
  const resolved = acceptable(first)
  const verified = purchaseStreams.find(candidate => acceptable(candidate) && candidate.delivered !== 'atmos')
  const file = (verified && (!resolved || compareAudioQuality(verified.delivered, resolved.delivered) > 0) ? verified : resolved)
    ?? (lower !== desired ? acceptable(await stream(requests, numericId, lower)) : null)
    ?? purchaseStreams.find(candidate => candidate.delivered !== 'atmos')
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
    if (requested?.available && !requested.reachable && !requested.streamUnavailable && details && !meetsMembership(details.accountMembership, requested.membership))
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
