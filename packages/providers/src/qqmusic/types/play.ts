/**
 * QQ Music's native quality tiers, mapped onto the shared ladder.
 *
 * QQ names tiers by file code rather than by listening level: `m4a` is its
 * 96 kbps AAC tier, `128`/`320` are the MP3 ones, and `flac` is lossless. The
 * mapping below is the only place that translation lives, so the rest of the
 * provider — and everything above it — speaks {@link AudioQuality}.
 */

import type {AudioQuality} from '../../music/quality'

export type QQMusicPlayQuality = 'm4a' | '128' | '320' | 'flac'

export interface QQMusicQualitySpec {
  /** Shared ladder rung this tier maps onto. */
  quality: AudioQuality
  /** Nominal bitrate in kbps; null for lossless. */
  bitrateKbps: number | null
  /** Container the tier is delivered in. */
  format: string
  /** Filename prefix `vkey` expects for this tier. */
  prefix: string
  /** Filename extension. */
  ext: string
  /** Field `midurlinfo` uses to report the file size, when it does. */
  sizeKey: string | null
}

export const QUALITY_SPEC: Record<QQMusicPlayQuality, QQMusicQualitySpec> = {
  m4a: {quality: 'low', bitrateKbps: 96, format: 'm4a', prefix: 'C400', ext: '.m4a', sizeKey: 'size_96aac'},
  '128': {quality: 'standard', bitrateKbps: 128, format: 'mp3', prefix: 'M500', ext: '.mp3', sizeKey: 'size_128mp3'},
  '320': {quality: 'high', bitrateKbps: 320, format: 'mp3', prefix: 'M800', ext: '.mp3', sizeKey: 'size_320mp3'},
  flac: {quality: 'lossless', bitrateKbps: null, format: 'flac', prefix: 'F000', ext: '.flac', sizeKey: 'size_flac'},
}

/** Native tier for each shared rung. Every rung is available on QQ. */
export const QUALITY_OF: Record<AudioQuality, QQMusicPlayQuality> = {
  low: 'm4a',
  standard: '128',
  high: '320',
  lossless: 'flac',
}

/** Tiers ordered best first, which is also the order to probe them in. */
export const QUALITY_ORDER: readonly QQMusicPlayQuality[] = ['flac', '320', '128', 'm4a']

/** Filename prefix + extension per play quality (used by vkey.GetVkeyServer). */
export const QUALITY_FILE_FORMAT: Record<QQMusicPlayQuality, {prefix: string; ext: string}> = {
  m4a: {prefix: QUALITY_SPEC.m4a.prefix, ext: QUALITY_SPEC.m4a.ext},
  '128': {prefix: QUALITY_SPEC['128'].prefix, ext: QUALITY_SPEC['128'].ext},
  '320': {prefix: QUALITY_SPEC['320'].prefix, ext: QUALITY_SPEC['320'].ext},
  flac: {prefix: QUALITY_SPEC.flac.prefix, ext: QUALITY_SPEC.flac.ext},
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
