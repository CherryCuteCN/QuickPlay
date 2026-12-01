// Shared by the main process and the sandboxed preload. No Electron or Node imports.

import {
  DEFAULT_MEMBERSHIP,
  isMembership,
  isRenewalPeriod,
  meetsMembership,
  membershipLevels,
  membershipRank,
  renewalPeriods,
  type Membership,
  type RenewalPeriod,
} from '../../../../shared/membership.js'

export {
  DEFAULT_MEMBERSHIP,
  isMembership,
  isRenewalPeriod,
  meetsMembership,
  membershipLevels,
  membershipRank,
  renewalPeriods,
}
export type { Membership, RenewalPeriod }

export const QQMUSIC_CACHED_STATUS = 'quickplay:qqmusic:cached-status'
export const QQMUSIC_REFRESH_STATUS = 'quickplay:qqmusic:refresh-status'
export const QQMUSIC_START = 'quickplay:qqmusic:start'
export const QQMUSIC_POLL = 'quickplay:qqmusic:poll'
export const QQMUSIC_CANCEL = 'quickplay:qqmusic:cancel'
export const QQMUSIC_REVOKE = 'quickplay:qqmusic:revoke'
export const QQMUSIC_PLAY = 'quickplay:qqmusic:play'
export const QQMUSIC_QUALITIES = 'quickplay:qqmusic:qualities'
export const QQMUSIC_HIGHLIGHT = 'quickplay:qqmusic:highlight'
/** Timed lyric sheet for one song, original and translation already aligned. */
export const QQMUSIC_LYRIC = 'quickplay:qqmusic:lyric'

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
 * The "follow the platform" request, mirroring `AUTO_QUALITY` in the providers
 * package. Most tracks have no tape master, so requesting a fixed rung would
 * report ordinary catalogue gaps as downgrades.
 */
export const AUTO_QUALITY = 'auto' as const

/** What a listener may ask for: a fixed rung, or the platform's own ceiling. */
export type QualityRequest = AudioQuality | typeof AUTO_QUALITY

export function isQualityRequest(value: unknown): value is QualityRequest {
  return value === AUTO_QUALITY || isAudioQuality(value)
}

/** Why a request did not arrive at the requested rung. */
export type QualityShortfall = 'account' | 'library' | 'mix'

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
  /** True when the track's master is known to carry this tier at all. */
  available: boolean
  /** True when the signed-in account can stream it right now. */
  reachable: boolean
  /**
   * File size the platform declared for this tier, in bytes.
   *
   * `null` is "the platform did not say", which is not the same as `0` ("this
   * master carries no such file") — a locked row claiming the latter without
   * evidence is the misleading answer this field exists to prevent.
   */
  declaredBytes: number | null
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
  /** What was asked for: a fixed rung, or `auto` for the track's own ceiling. */
  requested: QualityRequest
  /**
   * The concrete rung the request settled on.
   *
   * `auto` resolves to the track's best stereo tier before anything is probed,
   * so the renderer can report "Hi-Res" rather than an opaque "auto".
   */
  target: AudioQuality
  /** Level actually served. Differs when the account or the library caps it. */
  delivered: AudioQuality
  /** Why `delivered` is below `target`, null when nothing was lost. */
  shortfall: QualityShortfall | null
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
  /**
   * When the held plan lapses, epoch milliseconds; `null` when signed out or
   * when QQ did not report an end date.
   *
   * `null` is deliberately not "expired": an open-ended package and an
   * undisclosed date look the same upstream, and the settings row must not
   * claim either.
   */
  expiresAt: number | null
  /**
   * True when the plan renews by itself (连续包月/包季/包年), false when it will
   * lapse, `null` when QQ did not disclose the renewal contract.
   */
  autoRenew: boolean | null
  /** Billing period of the renewal; `null` when not reported. */
  renewPeriod: RenewalPeriod | null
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
/** One word of a line, timed by the platform rather than inferred from the text. */
export interface QQMusicLyricWord {
  text: string
  /** Start time, in seconds from the top of the track. */
  start: number
  /** End time in seconds. Equal to `start` when the platform gave no duration. */
  end: number
}

/** One timed lyric line, in the shape the overlay can hand to `@quickplay/lyrics`. */
export interface QQMusicLyricLine {
  /** Line start, in seconds from the top of the track. */
  time: number
  text: string
  /** A translation sharing this line's timestamp, when the provider ships one. */
  translation: string | null
  /**
   * Line end in seconds, when the sheet declared one.
   *
   * Null means the platform timed line starts only, so the overlay plans the
   * line's length itself rather than drawing a zero-length one.
   */
  end: number | null
  /**
   * Word-level timings, in order. Empty when the track has only line timings.
   *
   * This is the whole reason the overlay can replay a performance instead of
   * estimating it, so it crosses the process boundary intact.
   */
  words: QQMusicLyricWord[]
}

/** The lyric sheet for one song. An empty `lines` means the track has no words. */
export interface QQMusicLyricSheet {
  songId: string
  /**
   * Whether `lines` carry word timings.
   *
   * Sent alongside rather than derived from the lines so the overlay can tell
   * "no words on this sheet" from "no words this line" without scanning every
   * line of the sheet on each clock tick.
   */
  wordTimed: boolean
  lines: QQMusicLyricLine[]
}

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
