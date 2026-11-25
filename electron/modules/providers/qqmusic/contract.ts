// Shared by the main process and the sandboxed preload. No Electron or Node imports.

import {
  DEFAULT_MEMBERSHIP,
  isMembership,
  meetsMembership,
  membershipLevels,
  membershipRank,
  type Membership,
} from '../../../../shared/membership.js'

export { DEFAULT_MEMBERSHIP, isMembership, meetsMembership, membershipLevels, membershipRank }
export type { Membership }

export const QQMUSIC_STATUS = 'quickplay:qqmusic:status'
export const QQMUSIC_START = 'quickplay:qqmusic:start'
export const QQMUSIC_POLL = 'quickplay:qqmusic:poll'
export const QQMUSIC_CANCEL = 'quickplay:qqmusic:cancel'
export const QQMUSIC_REVOKE = 'quickplay:qqmusic:revoke'
export const QQMUSIC_PLAY = 'quickplay:qqmusic:play'
export const QQMUSIC_QUALITIES = 'quickplay:qqmusic:qualities'
export const QQMUSIC_HIGHLIGHT = 'quickplay:qqmusic:highlight'

/**
 * Shared quality ladder, re-exported here so this contract file stays free of
 * package imports (it is bundled into the sandboxed preload).
 *
 * Keep in sync with `packages/providers/src/music/quality.ts`; the two are the
 * same rungs, and the main process validates against it on every IPC call. The
 * three rungs above `lossless` are the paid masters — without them a
 * super-member tier could never cross the IPC boundary.
 */
export const audioQualities = ['low', 'standard', 'high', 'lossless', 'hires', 'master', 'atmos'] as const

export type AudioQuality = (typeof audioQualities)[number]

export function isAudioQuality(value: unknown): value is AudioQuality {
  return typeof value === 'string' && (audioQualities as readonly string[]).includes(value)
}

/**
 * One platform tier as the picker shows it.
 *
 * `label` is the platform's own name ("SQ 无损", "高品质 HQ 320kbps"), which is
 * the string a listener recognises; `membership` is the plan the tier costs, so
 * a locked row can say *which* plan it needs rather than just being greyed out.
 */
export interface QualityTierInfo {
  /** Stable id inside the provider, e.g. `flac`. */
  id: string
  /** Canonical rung this tier maps onto. */
  quality: AudioQuality
  /** The platform's own tier name. */
  label: string
  bitrateKbps: number | null
  format: string | null
  /** Sample rate in Hz, what separates hi-res from CD quality. Null when unknown. */
  sampleRateHz: number | null
  /** Bit depth, 16 for CD and 24 for hi-res. Null when unknown. */
  bitDepth: number | null
  /** Plan required to stream this tier. `free` when open to all. */
  membership: Membership
  /** True when the track's master carries this tier at all. */
  available: boolean
  /** True when the signed-in account can stream it right now. */
  reachable: boolean
}

/** The quality menu for one song. */
export interface QQMusicQualityMenu {
  songId: string
  /** Every platform tier, best first. */
  tiers: QualityTierInfo[]
  /** Plan required to play the track at all. */
  membership: Membership
  /** Plan the signed-in account holds, so a refused tier can name what it needs. */
  accountMembership: Membership
  /** Best rung the account can stream right now, null when nothing is playable. */
  best: AudioQuality | null
}

/**
 * A resolved, time-limited stream.
 *
 * The renderer never sees the credential, only this signed url, which is why
 * playback has to be re-resolved before every retry.
 */
export interface QQMusicPlayback {
  url: string
  /** Level that was asked for. */
  requested: AudioQuality
  /** Level actually served. Differs when the account cannot reach `requested`. */
  delivered: AudioQuality
  /** Platform tier id of the delivered stream, e.g. `hires`. */
  deliveredTierId: string | null
  /** Nominal bitrate of the delivered stream, null when unknown. */
  bitrateKbps: number | null
  /** Container of the delivered stream, e.g. `mp3`, `flac`. */
  format: string | null
  /** Sample rate of the delivered stream in Hz, null when unknown. */
  sampleRateHz: number | null
  /** Bit depth of the delivered stream, 16 for CD and 24 for hi-res. */
  bitDepth: number | null
  /** Levels reachable for this song, best first. */
  available: AudioQuality[]
  /** The full tier menu this stream was chosen from, best first. */
  tiers: QualityTierInfo[]
  /** Cover the OS media panel and the queue can show, null when unknown. */
  artwork: string | null
}

export interface QQMusicAuthStatus {
  signedIn: boolean
  nickname: string | null
  /** Plan behind the saved credential; `free` when signed out. */
  membership: Membership
}

/** Where a hook point came from, so the marker can be honest about accuracy. */
export type QQMusicHighlightSource = 'platform' | 'lyric'

/**
 * Where the chorus starts on one track, in seconds — what the capsule marks on
 * its seek bar.
 *
 * A single position, deliberately: a marker needs a start and nothing else, and
 * every platform can answer with one number whether it declares the hook or
 * derives it from lyrics.
 */
export interface QQMusicHighlight {
  songId: string
  /** Chorus start in seconds from the top of the track. */
  at: number
  /** `platform` when QQ declared the position, `lyric` when it was derived. */
  source: QQMusicHighlightSource
}

export interface QQMusicQrImage {
  imageBase64: string
  mimeType: 'image/png'
}

export type QQMusicQrEvent = 'waiting' | 'scanned' | 'done' | 'expired' | 'refused'

export interface QQMusicPollResult {
  event: QQMusicQrEvent
  nickname: string | null
}
