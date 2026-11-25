// Display helpers for the membership ladder.
//
// The ladder itself lives in `@quickplay/providers`; this only decides how a
// level reads on screen. A bare `vip` is not a label, and a badge that says
// "VIP" for a super-member track is exactly the kind of claim that gets a
// listener to sign up for the wrong plan.

import type { Membership, QualityOffer } from '@quickplay/providers'

/** Sorts a level for display order; stronger plans rank higher. */
export function membershipWeight(membership: Membership): number {
  switch (membership) {
    case 'free':
      return 0
    case 'vip':
      return 1
    case 'svip':
      return 2
  }
}

/** True when the account's plan can stream the tier. */
export function tierUnlocked(tier: QualityOffer, held: Membership | null | undefined): boolean {
  return membershipWeight(held ?? 'free') >= membershipWeight(tier.membership)
}
