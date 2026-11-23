/**
 * One audio quality vocabulary for every provider.
 *
 * Services describe the same four listening tiers with wildly different words:
 * QQ Music says `m4a` / `128` / `320` / `flac`, NetEase says `standard` /
 * `higher` / `exhigh` / `lossless` (plus spatial tiers), Hi-Fi services say
 * `SQ` / `Hi-Res`, and a UI may simply say "流畅 / 标准 / 高品质 / 无损".
 *
 * The contract here is that all of those mean the *same thing*: four rungs,
 * worst to best, with a defined nominal bitrate so picking "high" on one
 * platform sounds like picking "high" on another. Providers keep their native
 * codes internally; callers only ever speak {@link AudioQuality}.
 *
 * Unknown words are rejected rather than guessed, so a typo in a settings file
 * falls back to the caller's default instead of silently downgrading a stream.
 */

/** The canonical ladder, ordered worst to best. */
export const audioQualities = ['low', 'standard', 'high', 'lossless'] as const

export type AudioQuality = (typeof audioQualities)[number]

/** Used whenever a caller does not pick a level. Matches every provider's default. */
export const DEFAULT_AUDIO_QUALITY: AudioQuality = 'standard'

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
    'lossless', 'losslesshigh', 'flac', 'sq', 'cd', 'cdquality', 'hires', 'hireslossless',
    'alac', 'ape', 'wav', 'dsd',
    // NetEase's immersive / master tiers sit above CD quality; the ladder ends
    // at lossless, so they all resolve here instead of being unsupported.
    'jymaster', 'master', 'sky', 'jyeffect',
    '无损', '臻品母带',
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
 * free account degradinging gently through `high`/`standard`, while a "low"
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
    .reverse()
  const above = audioQualities
    .filter(quality => compareAudioQuality(quality, requested) > 0 && available.has(quality))

  return [requested, ...below, ...above]
}
