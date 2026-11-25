// Display helpers for the quality ladder.
//
// The ladder, the alias table, and the platform tier shape all live in
// `@quickplay/providers`; this file only decides how they read on screen. One
// rule drives all of it: never show a level without saying what it costs, and
// never offer a tier the account cannot stream as if it were a choice.

import { audioQualityInfo, type Membership, type QualityOffer } from '@quickplay/providers'
import { membershipWeight, tierUnlocked } from './membership'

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
 * Distinguishes "your plan cannot stream this" from "this track has no such
 * master": both leave a row unselectable, but only the first is something a
 * listener can fix by subscribing, and telling them otherwise is a dark pattern.
 *
 * Returns a key under `player.quality`, which is where both the capsule and the
 * settings page read their quality labels from.
 */
export function lockedReasonKey(tier: QualityOffer, held: Membership | null | undefined): string | null {
  if (tier.reachable)
    return null
  if (!tier.available)
    return 'player.quality.locked.missing'
  if (!tierUnlocked(tier, held))
    return tier.membership === 'svip' ? 'player.quality.locked.svip' : 'player.quality.locked.vip'
  // Available and the plan covers it, yet the provider refused to sign it: the
  // master exists but this account still cannot stream it (regional rights, a
  // purchase-only album). The honest label is "unavailable".
  return 'player.quality.locked.unavailable'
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
