// Display helpers for the quality ladder.
//
// The ladder, the alias table, and the platform tier shape all live in
// `@quickplay/providers`; this file only decides how they read on screen. Two
// rules drive all of it: never show a level without saying what it costs, and
// never blame the listener for something the catalogue decided — "this song has
// no master" and "your plan cannot stream the master" are different sentences,
// and only one of them is worth a warning.

import { audioQualityInfo, type AudioQuality, type Membership, type QualityOffer, type QualityShortfall } from '@quickplay/providers'
import { membershipWeight, tierUnlocked } from './membership'

/** A shared quality level only identifies a tier when exactly one tier uses it. */
export function findQualityTier(
  tiers: readonly QualityOffer[],
  quality: AudioQuality | undefined,
  tierId: string | null = null,
): QualityOffer | undefined {
  if (tierId)
    return tiers.find(tier => tier.id === tierId)
  const matches = tiers.filter(tier => tier.quality === quality)
  return matches.length === 1 ? matches[0] : undefined
}

/** A tier's own line in a picker: its container and, when known, what it delivers. */
export function tierDetail(tier: QualityOffer): string {
  const container = tier.format ? tier.format.toUpperCase() : ''
  // Lossless and above report no nominal bitrate (it depends on the master), so
  // the sample rate and bit depth are the honest detail — that is also the only
  // thing that tells Hi-Res and the tape master apart from CD-quality SQ.
  const depth = tier.bitDepth ? `${tier.bitDepth}bit` : ''
  const rate = tier.sampleRateHz ? `${formatRate(tier.sampleRateHz)} kHz` : ''
  const bitrate = tier.bitrateKbps !== null ? `${tier.bitrateKbps} kbps` : ''
  return [container, [depth, rate].filter(part => part.length > 0).join('/'), bitrate]
    .filter(part => part.length > 0)
    .join(' · ')
}

/** kHz as a trimmed decimal, so 44100 reads "44.1" and 48000 reads "48". */
function formatRate(hz: number): string {
  return String(Math.round(hz / 100) / 10)
}

/**
 * What to paint beside a locked tier.
 *
 * Four answers that leave a row unselectable for four different reasons:
 * the platform reported no such file, the platform never said, the plan is too
 * weak, or the tier exists and the plan covers it yet the provider still
 * refused. Only the plan ones are the listener's to fix, so only those get a
 * subscription badge — and "no such file" is only claimed when the platform
 * actually reported a zero size, never inferred from silence.
 *
 * Returns a key under `player.quality`, which is where both the capsule and the
 * settings page read their quality labels from.
 */
export function lockedReasonKey(tier: QualityOffer, held: Membership | null | undefined): string | null {
  if (tier.reachable)
    return null
  // The file table explicitly reported no file for this tier: the song simply
  // has no such master, and no plan changes that.
  if (tier.declaredBytes === 0)
    return 'player.quality.locked.missing'
  if (tier.streamUnavailable)
    return 'player.quality.locked.streamUnavailable'
  if (tier.available)
    return tierUnlocked(tier, held) ? 'player.quality.locked.unavailable' : planKey(tier.membership)
  // The platform never reported a size for this tier. If the account cannot buy
  // it anyway, the plan is the honest explanation; otherwise the reason is
  // genuinely unknown and must not be dressed up as either answer.
  return tierUnlocked(tier, held) ? 'player.quality.locked.unknown' : planKey(tier.membership)
}

/**
 * Whether a locked row should still advertise the plan it costs.
 *
 * A tier the song does not have is not something a subscription can unlock, so
 * painting "Super VIP" beside "not on this track" is an offer the platform
 * cannot honour.
 */
export function offersPlan(tier: QualityOffer): boolean {
  if (tier.membership === 'free')
    return false
  return tier.declaredBytes !== 0 && !tier.streamUnavailable
}

function planKey(membership: Membership): string {
  return membership === 'svip' ? 'player.quality.locked.svip' : 'player.quality.locked.vip'
}

/**
 * Whether the stream fell short for a reason the listener can act on.
 *
 * A catalogue gap is not a warning: most songs have no tape master, and
 * amber-flagging every one of them trains the listener to ignore the badge that
 * exists for the case they *can* fix.
 */
export function isActionableShortfall(shortfall: QualityShortfall | null | undefined): boolean {
  return shortfall === 'account'
}

/**
 * The note to show under the tier sheet, or null when nothing needs saying.
 *
 * `library` and `mix` are stated plainly and without alarm, because they
 * describe the song rather than the account.
 */
export function shortfallNoteKey(shortfall: QualityShortfall | null | undefined): string | null {
  switch (shortfall) {
    case 'account':
      return 'player.quality.shortfall.account'
    case 'library':
      return 'player.quality.shortfall.library'
    case 'mix':
      return 'player.quality.shortfall.mix'
    default:
      return null
  }
}

/**
 * Sorts tiers for a picker: best first, and inside one rung the cheapest plan
 * first, so the row a free listener can actually pick shows above the one they
 * cannot.
 */
export function sortTiers(tiers: readonly QualityOffer[]): QualityOffer[] {
  return [...tiers].sort((left, right) => {
    if (left.quality !== right.quality)
      return audioQualityInfo[right.quality].rank - audioQualityInfo[left.quality].rank
    return membershipWeight(left.membership) - membershipWeight(right.membership)
  })
}
