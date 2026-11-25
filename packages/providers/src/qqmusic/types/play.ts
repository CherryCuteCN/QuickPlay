/**
 * QQ Music's native quality tiers, mapped onto the shared ladder.
 *
 * QQ names tiers by file code rather than by listening level: `m4a` is its
 * 96 kbps AAC tier, `128`/`320` are the MP3 ones, and `flac` is SQ lossless.
 * The mapping below is the only place that translation lives, so the rest of
 * the provider — and everything above it — speaks {@link AudioQuality} and, for
 * the picker, {@link QualityTier}.
 *
 * Every tier also declares the plan QQ gates it behind. That is not cosmetics:
 * the answer to "why can't I pick 320 kbps" is "it needs a luxury green
 * diamond", and a picker that cannot say so is the one thing listeners complain
 * about. The plan a tier needs is stable platform policy; whether *this*
 * account can stream it is what the vkey probe answers.
 */

import type { AudioQuality, QualityTier } from '../../music/quality'
import type { Membership } from '../../music/membership'

export type QQMusicPlayQuality = 'm4a' | '128' | '320' | 'flac'

export interface QQMusicQualitySpec {
  /** Native code, also the stable id a caller pins a tier with. */
  id: QQMusicPlayQuality
  /** Shared ladder rung this tier maps onto. */
  quality: AudioQuality
  /** QQ's own name for the tier, shown as-is in a picker. */
  label: string
  /** Nominal bitrate in kbps; null for lossless. */
  bitrateKbps: number | null
  /** Container the tier is delivered in. */
  format: string
  /** Filename prefix `vkey` expects for this tier. */
  prefix: string
  /** Filename extension. */
  ext: string
  /** Field `midurlinfo` / `track_info.file` uses to report the file size. */
  sizeKey: string
  /** Plan a listener needs before QQ serves this tier. */
  membership: Membership
}

export const QUALITY_SPEC: Record<QQMusicPlayQuality, QQMusicQualitySpec> = {
  m4a: {
    id: 'm4a',
    quality: 'low',
    label: '流畅 AAC 96kbps',
    bitrateKbps: 96,
    format: 'm4a',
    prefix: 'C400',
    ext: '.m4a',
    sizeKey: 'size_96aac',
    // Open to guests: the tier a signed-out listener always gets.
    membership: 'free',
  },
  '128': {
    id: '128',
    quality: 'standard',
    label: '标准 MP3 128kbps',
    bitrateKbps: 128,
    format: 'mp3',
    prefix: 'M500',
    ext: '.mp3',
    sizeKey: 'size_128mp3',
    membership: 'free',
  },
  '320': {
    id: '320',
    quality: 'high',
    label: '高品质 HQ 320kbps',
    bitrateKbps: 320,
    format: 'mp3',
    prefix: 'M800',
    ext: '.mp3',
    sizeKey: 'size_320mp3',
    // 320 kbps is the first rung behind QQ's luxury green diamond.
    membership: 'vip',
  },
  flac: {
    id: 'flac',
    quality: 'lossless',
    label: '无损 SQ FLAC',
    bitrateKbps: null,
    format: 'flac',
    prefix: 'F000',
    ext: '.flac',
    sizeKey: 'size_flac',
    // SQ lossless is also a green-diamond feature; a super member adds the
    // 24-bit masters, which ride the same filename and surface as this tier.
    membership: 'vip',
  },
}

/** Native tier for each shared rung. Every rung is available on QQ. */
export const QUALITY_OF: Record<AudioQuality, QQMusicPlayQuality> = {
  low: 'm4a',
  standard: '128',
  high: '320',
  lossless: 'flac',
}

/** Tiers ordered best first, which is also the order to probe and to render. */
export const QUALITY_ORDER: readonly QQMusicPlayQuality[] = ['flac', '320', '128', 'm4a']

/** Filename prefix + extension per play quality (used by vkey.GetVkeyServer). */
export const QUALITY_FILE_FORMAT: Record<QQMusicPlayQuality, { prefix: string; ext: string }> = {
  m4a: { prefix: QUALITY_SPEC.m4a.prefix, ext: QUALITY_SPEC.m4a.ext },
  '128': { prefix: QUALITY_SPEC['128'].prefix, ext: QUALITY_SPEC['128'].ext },
  '320': { prefix: QUALITY_SPEC['320'].prefix, ext: QUALITY_SPEC['320'].ext },
  flac: { prefix: QUALITY_SPEC.flac.prefix, ext: QUALITY_SPEC.flac.ext },
}

/**
 * QQ's tier list in the shape a picker renders, best first.
 *
 * This is what "pull the platform's qualities" yields: QQ's own names, the file
 * each tier delivers, and the plan it costs. Which of them a *given song* can
 * be served at is a per-song question — see `QualityOffer`.
 */
export const QUALITY_TIERS: readonly QualityTier[] = QUALITY_ORDER.map(id => tierOf(QUALITY_SPEC[id]))

/** The picker shape of one native tier. */
export function tierOf(spec: QQMusicQualitySpec): QualityTier {
  return {
    id: spec.id,
    quality: spec.quality,
    label: spec.label,
    bitrateKbps: spec.bitrateKbps,
    format: spec.format,
    membership: spec.membership,
  }
}

export interface QQMusicPlayInfo {
  songmid: string
  /** Absolute audio stream URL, null when the vkey request failed for the song. */
  url: string | null
  quality: QQMusicPlayQuality
  /** Declared file size in bytes, when available. */
  size: number | null
}

/** One tier as probed by `getPlayOptions`. */
export interface QQMusicPlayOption {
  quality: QQMusicPlayQuality
  url: string | null
  size: number | null
}
