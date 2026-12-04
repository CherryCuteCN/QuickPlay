/**
 * One audio quality vocabulary for every provider.
 *
 * Services describe the same listening tiers with wildly different words:
 * QQ Music says `m4a` / `128` / `320` / `flac`, NetEase says `standard` /
 * `higher` / `exhigh` / `lossless` (plus spatial tiers), Hi-Fi services say
 * `SQ` / `Hi-Res`, and a UI may simply say "流畅 / 标准 / 高品质 / 无损".
 *
 * The contract here is that all of those mean the *same thing*: four rungs,
 * worst to best, with a defined nominal bitrate so picking "high" on one
 * platform sounds like picking "high" on another. Providers keep their native
 * codes internally; callers only ever speak {@link AudioQuality}.
 *
 * A rung is the *listening level*, not the platform's tier list: QQ ships more
 * masters (SQ 无损 and 臻品母带 both sit at `lossless`) and gates each behind a
 * different plan. {@link QualityTier} is that richer shape — what the platform
 * calls the tier, what it delivers, and which membership unlocks it — and it is
 * what a quality picker renders.
 *
 * Unknown words are rejected rather than guessed, so a typo in a settings file
 * falls back to the caller's default instead of silently downgrading a stream.
 */

import { meetsMembership, type Membership } from './membership'

/**
 * The canonical ladder, ordered worst to best.
 *
 * The top rungs are the ones that matter to a paying listener: `lossless` is
 * CD-quality FLAC, `hires` is a 24-bit master above it, `atmos` is a spatial
 * mix, and `master` is the platform's own tape-grade master. They are separate
 * rungs on purpose — collapsing them into one "lossless" level was why a
 * super-member tier could never be shown as its own choice.
 *
 * The order is fidelity-first: a spatial mix sits above hi-res because it costs
 * the same plan and delivers more channels, but the tape master outranks both.
 */
export const audioQualities = ['low', 'standard', 'high', 'lossless', 'hires', 'atmos', 'master'] as const

export type AudioQuality = (typeof audioQualities)[number]

/** Used whenever a caller does not pick a level. Matches every provider's default. */
export const DEFAULT_AUDIO_QUALITY: AudioQuality = 'standard'

/**
 * The "follow the platform" request.
 *
 * A track's ceiling is the *library*, not the listener: plenty of songs have no
 * tape master, or top out at HQ, and a service that only ever offers a fixed
 * rung turns that ordinary fact into a permanent "you were downgraded" warning.
 * `auto` asks for the best rung this track and this account can actually reach,
 * so a catalogue without masters simply plays at its own ceiling with no
 * complaint — while an explicit pick still reports honestly when it was capped.
 */
export const AUTO_QUALITY = 'auto' as const

/** What a listener can ask for: a fixed rung, or the platform's own ceiling. */
export type QualityRequest = AudioQuality | typeof AUTO_QUALITY

/**
 * The default request, and deliberately not a rung.
 *
 * A fixed default (`standard`) silently capped every listener who never opened
 * settings at 128 kbps, even on a super-member account with a 24-bit master
 * available. Following the platform is the only default that is never wrong.
 */
export const DEFAULT_QUALITY_REQUEST: QualityRequest = AUTO_QUALITY

/**
 * Why a request did not arrive at the requested rung.
 *
 * Three genuinely different situations that a single "degraded" flag conflates:
 * the account was refused (something a listener can fix by subscribing), the
 * library has no such master (nothing anyone can fix — the normal case), or the
 * only remaining mix is a spatial one (a different mix, not a worse file).
 */
export type QualityShortfall = 'account' | 'library' | 'mix'

export interface AudioQualityInfo {
  quality: AudioQuality
  /** English label. UI layers translate it; no locale lives in this package. */
  label: string
  /**
   * Nominal bitrate in kbps for the level.
   *
   * Null for lossless, where the number depends on the source master. Providers
   * are expected to hit or beat this, never undercut it.
   */
  bitrateKbps: number | null
  /** True when the level is bit-exact (CD quality or better). */
  lossless: boolean
  /** Position on the ladder; higher is better. */
  rank: number
}

export const audioQualityInfo: Record<AudioQuality, AudioQualityInfo> = {
  low: { quality: 'low', label: 'Low', bitrateKbps: 96, lossless: false, rank: 0 },
  standard: { quality: 'standard', label: 'Standard', bitrateKbps: 128, lossless: false, rank: 1 },
  high: { quality: 'high', label: 'High', bitrateKbps: 320, lossless: false, rank: 2 },
  lossless: { quality: 'lossless', label: 'Lossless', bitrateKbps: null, lossless: true, rank: 3 },
  hires: { quality: 'hires', label: 'Hi-Res', bitrateKbps: null, lossless: true, rank: 4 },
  atmos: { quality: 'atmos', label: 'Spatial', bitrateKbps: null, lossless: true, rank: 5 },
  // The tape master sits on top: it is the highest-fidelity mix a platform
  // ships, so a picker's "best" and a default selection must land here.
  master: { quality: 'master', label: 'Master', bitrateKbps: null, lossless: true, rank: 6 },
}

/**
 * One platform tier, as the platform itself describes it.
 *
 * This is the vocabulary a settings screen renders: the tier's own name, the
 * bitrate and container it delivers, and — the part listeners always ask about
 * — which plan unlocks it. Providers build these from their own tier tables, so
 * the list a caller shows is the platform's list, not a hardcoded guess.
 */
export interface QualityTier {
  /** Stable id inside one provider, e.g. `flac` or `master`. */
  id: string
  /** Canonical rung the platform tier maps onto. */
  quality: AudioQuality
  /** The platform's own name for the tier, e.g. `SQ 无损` or `MP3 320kbps`. */
  label: string
  bitrateKbps: number | null
  /** Container the tier is delivered in, e.g. `mp3`, `flac`. */
  format: string | null
  /**
   * Sample rate in Hz, when the platform reports one.
   *
   * This — not the bitrate — is what separates the paid masters from CD-quality
   * FLAC, since a lossless file's bitrate is whatever its content happens to
   * need. Null when the platform does not say.
   */
  sampleRateHz?: number | null
  /** Bit depth, when the platform reports one (16 for CD, 24 for hi-res). */
  bitDepth?: number | null
  /** Plan a listener needs before this tier streams. `free` when open to all. */
  membership: Membership
}

/**
 * A platform tier for one specific song.
 *
 * `available` and `reachable` are two different questions, and answering them
 * with one flag is what makes quality pickers lie: a track may have a lossless
 * master the account cannot stream, or a plan that has nothing to stream it
 * from. Only `available && reachable` is a tier worth offering.
 */
export interface QualityOffer extends QualityTier {
  /**
   * True when the track's master is *known* to carry this tier.
   *
   * False covers both "the platform said this master has no such file" and
   * "the platform said nothing" — use {@link declaredBytes} when the difference
   * matters, because telling a listener "this song has no lossless version"
   * when the platform only failed to answer is a claim nobody can support.
   */
  available: boolean
  /** True when the signed-in account can actually stream it right now. */
  reachable: boolean
  /** A playback request completed without returning a full stream at this tier. */
  streamUnavailable?: boolean
  /**
   * File size the platform declared for this tier, in bytes.
   *
   * The three states are genuinely different and must not be collapsed:
   * a number is the master's real size, `0` is the platform saying "this
   * master carries no such file", and `null` is "nobody told us". Null is the
   * one a picker must never render as a locked row.
   */
  declaredBytes?: number | null
}

/**
 * Every word a provider, an API payload, or a UI is known to use for each rung.
 *
 * Keys are compared after being lowercased and stripped of spaces, `_` and `-`,
 * so `Very High`, `very_high` and `veryhigh` are the same entry.
 */
const QUALITY_ALIASES: Record<AudioQuality, readonly string[]> = {
  low: [
    // Generic tiers
    'low', 'data', 'datasaver', 'smooth', 'efficient',
    // Format codes: a 96 kbps AAC file is what services call their low tier.
    'm4a', 'aac', 'aacp',
    // Numeric spellings
    '64', '64k', '64kbps', '96', '96k', '96kbps',
    // Chinese tier names
    '流畅', '低',
  ],
  standard: [
    'standard', 'normal', 'mid', 'medium', 'basic',
    'mp3',
    '128', '128k', '128kbps', '160', '160k', '192', '192k', '192kbps',
    '标准', '普通',
  ],
  high: [
    'high', 'higher', 'exhigh', 'veryhigh', 'extreme', 'hq', 'best',
    '256', '256k', '256kbps', '320', '320k', '320kbps',
    '极高', '高品质',
  ],
  lossless: [
    'lossless', 'losslesshigh', 'flac', 'sq', 'cd', 'cdquality',
    'alac', 'ape', 'wav',
    '无损',
  ],
  hires: [
    'hires', 'hireslossless', 'hiressq', 'hiresaudio', 'sqhires', 'hqres',
    'rs01',
    '高解析', '高解析度', 'Hi-Res',
  ],
  master: [
    'master', 'mastertape', 'masterquality', 'jymaster', 'ai00',
    'd00a', 'dsd',
    '臻品母带', '臻品音质', '母带',
  ],
  atmos: [
    'atmos', 'dolby', 'dolbyatmos', 'spatial', 'surround', 'jyeffect', 'sky',
    'q000', 'q001', '全景声', '臻品全景声',
  ],
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, '')
}

const ALIAS_INDEX: ReadonlyMap<string, AudioQuality> = new Map(
  audioQualities.flatMap(quality => [
    [quality, quality] as const,
    ...QUALITY_ALIASES[quality].map(alias => [normalizeKey(alias), quality] as const),
  ]),
)

/** True when `value` is already a canonical level. */
export function isAudioQuality(value: unknown): value is AudioQuality {
  return typeof value === 'string' && (audioQualities as readonly string[]).includes(value)
}

/**
 * Maps a bitrate onto the closest rung.
 *
 * Used for the numeric spellings providers use (`128`, `320`, `320kbps`) and as
 * a last resort for a bare number. Anything above 400 kbps is treated as
 * lossless, which is the only way a number that high makes sense.
 */
export function qualityFromBitrate(kbps: number): AudioQuality | null {
  if (!Number.isFinite(kbps) || kbps <= 0)
    return null
  if (kbps <= 112)
    return 'low'
  if (kbps <= 192)
    return 'standard'
  if (kbps <= 400)
    return 'high'
  return 'lossless'
}

/**
 * Resolves any known spelling onto the canonical ladder.
 *
 * Accepts a canonical level, a provider tier name (`exhigh`, `smooth`), a
 * native code (`flac`, `m4a`), a bitrate (`320kbps`, `320`, `320` as a number),
 * or a locale label (`无损`). Returns null for anything else — never a guess.
 */
export function normalizeAudioQuality(value: unknown): AudioQuality | null {
  if (typeof value === 'number')
    return qualityFromBitrate(value)
  if (typeof value !== 'string')
    return null

  const key = normalizeKey(value)
  if (key === '')
    return null

  const known = ALIAS_INDEX.get(key)
  if (known)
    return known

  // Any remaining numeric spelling, e.g. "500kbps" or a bare "192".
  const numeric = /^(\d{2,4})(?:k|kbps)?$/.exec(key)
  if (numeric?.[1])
    return qualityFromBitrate(Number(numeric[1]))
  return null
}

/** Ladder position of a level; use with `sort` to order best-first. */
export function qualityRank(quality: AudioQuality): number {
  return audioQualityInfo[quality].rank
}

/** Compares two levels by quality: negative when `left` is worse. */
export function compareAudioQuality(left: AudioQuality, right: AudioQuality): number {
  return qualityRank(left) - qualityRank(right)
}

/** The best level in `list`, or null when the list is empty. */
export function bestAudioQuality(list: readonly AudioQuality[]): AudioQuality | null {
  let best: AudioQuality | null = null
  for (const candidate of list) {
    if (!best || compareAudioQuality(candidate, best) > 0)
      best = candidate
  }
  return best
}

/**
 * Builds the ordered attempts for a request the provider may not fully serve.
 *
 * Order: the requested rung, then everything below it (best first), then
 * everything above it (cheapest first). That keeps a "lossless" request on a
 * free account degrading gently through `high`/`standard`, while a "low"
 * request on a provider that only stores 320 kbps still returns audio instead
 * of failing.
 *
 * Duplicates are dropped, and unsupported rungs never appear, so the caller can
 * simply try each entry in turn.
 */
export function planAudioQuality(
  requested: AudioQuality,
  supported: readonly AudioQuality[],
): AudioQuality[] {
  const available = new Set(supported)
  if (!available.has(requested))
    available.add(requested)

  const below = audioQualities
    .filter(quality => compareAudioQuality(quality, requested) < 0 && available.has(quality))
    // Best first, but the spatial mix goes to the very end: it is a *different
    // mix*, not a better file, so a "master" request on a track that only has a
    // surround render should still land on 320 kbps stereo, which every device
    // can play, instead of switching the listener into surround.
    .sort((left, right) => {
      const spatial = spatialWeight(left) - spatialWeight(right)
      return spatial !== 0 ? spatial : compareAudioQuality(right, left)
    })
  const above = audioQualities
    .filter(quality => compareAudioQuality(quality, requested) > 0 && available.has(quality))

  return [requested, ...below, ...above]
}

/** Sorts a spatial rung after every stereo one of the same fidelity. */
function spatialWeight(quality: AudioQuality): number {
  return quality === 'atmos' ? 1 : 0
}

/**
 * The rung `auto` lands on: the best playable one that is not a spatial mix.
 *
 * A spatial render only plays correctly through a surround path, so following
 * the platform must not silently move a listener onto one. Null when the track
 * has nothing playable at all.
 */
export function autoOffer(offers: readonly QualityOffer[]): QualityOffer | null {
  return reachableOffers(offers).find(offer => offer.quality !== 'atmos') ?? null
}

/**
 * Why a stream did not arrive at the requested rung, or null when it did.
 *
 * This is the difference between three situations a single "degraded" flag
 * conflates: the account was refused (fixable by subscribing), the library has
 * no such master (the normal case for most songs, and nothing anyone can fix),
 * and the only remaining option was a different mix.
 *
 * `auto` never reports a shortfall: its request *is* "whatever this track
 * reaches", so the catalogue's own ceiling is not a downgrade.
 */
export function qualityShortfall(
  requested: QualityRequest,
  delivered: AudioQuality,
  offers: readonly QualityOffer[],
  held?: Membership | null,
): QualityShortfall | null {
  if (requested === AUTO_QUALITY)
    return null
  if (compareAudioQuality(delivered, requested) >= 0)
    return null
  // A spatial render is not a worse file of the same mix; saying "degraded"
  // about it would be a different claim entirely.
  if (delivered === 'atmos')
    return 'mix'

  const same = offers.filter(offer => offer.quality === requested)
  // A tier on this rung that the master has and the account was refused.
  if (same.some(offer => offer.available))
    return 'account'
  // The platform explicitly reported no file for this rung.
  if (same.some(offer => offer.declaredBytes === 0))
    return 'library'
  // The platform said nothing about this rung. Blame the plan only when the
  // plan is *known* and cannot buy it anyway; otherwise we genuinely do not
  // know, and an unknown reason must not be dressed up as either answer.
  if (held !== undefined && same.length > 0 && same.every(offer => !meetsMembership(held, offer.membership)))
    return 'account'
  return null
}

/**
 * Tiers worth offering for a request: the master has them and the account can
 * stream them. Best first, which is the order every picker wants.
 */
export function reachableOffers(offers: readonly QualityOffer[]): QualityOffer[] {
  return offers
    .filter(offer => offer.available && offer.reachable)
    .sort((left, right) => compareAudioQuality(right.quality, left.quality))
}

/** The best tier a request can actually play, or null when nothing can. */
export function bestOffer(offers: readonly QualityOffer[]): QualityOffer | null {
  return reachableOffers(offers)[0] ?? null
}

/**
 * The tier a picker should preselect for this song.
 *
 * Preferring the best reachable master means a VIP account simply gets the
 * best file, while a free account lands on the best rung its plan can stream
 * instead of selecting something that can never play. The spatial mix is
 * skipped, exactly as `auto` skips it: it is a different mix, not a better one.
 */
export function preferredOfferQuality(offers: readonly QualityOffer[]): AudioQuality {
  return autoOffer(offers)?.quality ?? bestOffer(offers)?.quality ?? DEFAULT_AUDIO_QUALITY
}

/**
 * The offer for one rung, when the platform has one.
 *
 * A platform can ship several masters on the same rung (QQ has both `SQ` and
 * `臻品母带` at lossless), so this returns the best one the account can reach
 * and otherwise the best one the track merely has.
 */
export function offerOf(offers: readonly QualityOffer[], quality: AudioQuality): QualityOffer | null {
  const same = offers.filter(offer => offer.quality === quality)
  return bestOffer(same) ?? same[0] ?? null
}

/** Playable rungs, best first — the list a cycling control steps through. */
export function reachableQualities(offers: readonly QualityOffer[]): AudioQuality[] {
  const seen = new Set<AudioQuality>()
  for (const offer of reachableOffers(offers)) seen.add(offer.quality)
  return [...seen]
}

/**
 * Steps through a list of levels, wrapping at both ends.
 *
 * Used by a compact control that has no room for a menu: pressing it walks the
 * ladder instead of opening a list.
 */
export function cycleAudioQuality(
  list: readonly AudioQuality[],
  current: AudioQuality,
  step = 1,
): AudioQuality {
  if (list.length === 0)
    return current
  const index = list.indexOf(current)
  if (index < 0)
    return list[0] as AudioQuality
  const next = (index + (step % list.length) + list.length) % list.length
  return list[next] as AudioQuality
}
