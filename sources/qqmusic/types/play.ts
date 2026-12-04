/**
 * QQ Music's native quality tiers, mapped onto the shared ladder.
 *
 * QQ names tiers by file code rather than by listening level: `m4a` is its
 * 96 kbps AAC tier, `128`/`320` are the MP3 ones, and `flac` is SQ lossless.
 * Above those sit the super-member tiers — Hi-Res (`RS01`), the tape master
 * (`AI00`) and the spatial mixes (`Q000`/`Q001`) — which is why a menu with only
 * four rungs made the most expensive plans look like they changed nothing.
 *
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

import type { AudioQuality, QualityTier } from '../../../packages/providers/src/music/quality'
import type { Membership } from '../../../packages/providers/src/music/membership'

export type QQMusicPlayQuality
  = | 'm4a'
    | '128'
    | '320'
    | 'flac'
    | 'hires'
    | 'master'
    | 'atmos'

export interface QQMusicQualitySpec {
  /** Native code, also the stable id a caller pins a tier with. */
  id: QQMusicPlayQuality
  /** Shared ladder rung this tier maps onto. */
  quality: AudioQuality
  /** QQ's own name for the tier, shown as-is in a picker. */
  label: string
  /** Nominal bitrate in kbps; null for lossless and above. */
  bitrateKbps: number | null
  /** Container the tier is delivered in. */
  format: string
  /** Sample rate in Hz, null when the platform does not declare one. */
  sampleRateHz: number | null
  /** Bit depth, null when the platform does not declare one. */
  bitDepth: number | null
  /** Filename prefix `vkey` expects for this tier. */
  prefix: string
  /** Filename extension. */
  ext: string
  /**
   * Field of `track_info.file` that reports the file size.
   *
   * Plain keys are read directly; an indexed spelling such as `size_new[0]`
   * reads one slot of QQ's modern-quality array, which is where the master and
   * the spatial mixes are reported.
   */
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
    sampleRateHz: 44_100,
    bitDepth: 16,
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
    sampleRateHz: 44_100,
    bitDepth: 16,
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
    sampleRateHz: 44_100,
    bitDepth: 16,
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
    // CD quality: 44.1 kHz / 16-bit is the SQ master's contract.
    sampleRateHz: 44_100,
    bitDepth: 16,
    prefix: 'F000',
    ext: '.flac',
    sizeKey: 'size_flac',
    // SQ lossless is a green-diamond feature.
    membership: 'vip',
  },
  hires: {
    id: 'hires',
    quality: 'hires',
    label: 'Hi-Res 24bit',
    bitrateKbps: null,
    format: 'flac',
    // Hi-Res starts at 24-bit; the rate varies from 48 to 96 kHz per master.
    sampleRateHz: 96_000,
    bitDepth: 24,
    prefix: 'RS01',
    ext: '.flac',
    sizeKey: 'size_hires',
    // Hi-Res is where the super-member plan starts.
    membership: 'svip',
  },
  master: {
    id: 'master',
    quality: 'master',
    label: '臻品母带 24bit/192kHz',
    bitrateKbps: null,
    format: 'flac',
    sampleRateHz: 192_000,
    bitDepth: 24,
    prefix: 'AI00',
    ext: '.flac',
    // The master is reported in the modern-quality array, slot 0.
    sizeKey: 'size_new[0]',
    membership: 'svip',
  },
  atmos: {
    id: 'atmos',
    quality: 'atmos',
    label: '臻品全景声',
    bitrateKbps: null,
    format: 'flac',
    // The spatial mixes arrive as 16-bit/44.1 kHz immersive renders.
    sampleRateHz: 44_100,
    bitDepth: 16,
    prefix: 'Q000',
    ext: '.flac',
    // The stereo spatial mix is slot 1; 5.1 sits in slot 2 behind `Q001`.
    sizeKey: 'size_new[1]',
    membership: 'svip',
  },
}

/** Native tier for each shared rung. Every rung is available on QQ. */
export const QUALITY_OF: Record<AudioQuality, QQMusicPlayQuality> = {
  low: 'm4a',
  standard: '128',
  high: '320',
  lossless: 'flac',
  hires: 'hires',
  master: 'master',
  atmos: 'atmos',
}

/** Tiers ordered best first, which is also the order to probe and to render. */
export const QUALITY_ORDER: readonly QQMusicPlayQuality[] = ['master', 'atmos', 'hires', 'flac', '320', '128', 'm4a']

/** Filename prefix + extension per play quality (used by the vkey endpoints). */
export const QUALITY_FILE_FORMAT: Record<QQMusicPlayQuality, { prefix: string, ext: string }> = {
  m4a: { prefix: QUALITY_SPEC.m4a.prefix, ext: QUALITY_SPEC.m4a.ext },
  '128': { prefix: QUALITY_SPEC['128'].prefix, ext: QUALITY_SPEC['128'].ext },
  '320': { prefix: QUALITY_SPEC['320'].prefix, ext: QUALITY_SPEC['320'].ext },
  flac: { prefix: QUALITY_SPEC.flac.prefix, ext: QUALITY_SPEC.flac.ext },
  hires: { prefix: QUALITY_SPEC.hires.prefix, ext: QUALITY_SPEC.hires.ext },
  master: { prefix: QUALITY_SPEC.master.prefix, ext: QUALITY_SPEC.master.ext },
  atmos: { prefix: QUALITY_SPEC.atmos.prefix, ext: QUALITY_SPEC.atmos.ext },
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
    sampleRateHz: spec.sampleRateHz,
    bitDepth: spec.bitDepth,
    membership: spec.membership,
  }
}

/**
 * Reads the declared size of one tier out of `track_info.file`.
 *
 * Three answers, and they are genuinely different:
 *
 * - a number — the master's file size, `0` included (0 means "this master does
 *   not carry the tier");
 * - `0` for an index past the end of an existing `size_new` array, because the
 *   platform reported the array and simply has no slot there;
 * - `null` when the payload says nothing at all, which is not the same as
 *   saying "no" and must not be rendered as a locked tier.
 */
export function declaredSize(file: Record<string, unknown>, sizeKey: string): number | null {
  const indexed = /^([^[\]]+)\[(\d+)\]$/.exec(sizeKey)
  let raw: unknown
  if (indexed) {
    const value = file[indexed[1]!]
    if (!Array.isArray(value))
      return null
    const index = Number(indexed[2])
    raw = index < value.length ? value[index] : 0
  }
  else {
    raw = file[sizeKey]
  }
  if (typeof raw === 'number' && Number.isFinite(raw))
    return raw
  if (typeof raw === 'string' && raw !== '' && Number.isFinite(Number(raw)))
    return Number(raw)
  return null
}

export interface QQMusicPlayInfo {
  songmid: string
  /** Absolute audio stream URL, null when the vkey request failed for the song. */
  url: string | null
  quality: QQMusicPlayQuality
  /** Declared file size in bytes, when available. */
  size: number | null
  /**
   * Upstream authorization code for this tier, null when the call did not say.
   *
   * `0` means signed. A non-zero value is the platform refusing the tier — which
   * is the difference between "your plan lacks this" and "this master has no
   * such file", and the only evidence a locked row can honestly report.
   */
  result: number | null
}

/** One tier as probed by `getPlayOptions`. */
export interface QQMusicPlayOption {
  quality: QQMusicPlayQuality
  url: string | null
  size: number | null
  result: number | null
}
