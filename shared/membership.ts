// Shared by the search palette, the player capsule, and the Electron main
// process. No DOM, Node, or Electron imports: both typechecks have to accept it.

/**
 * Which plan a track needs before it plays, or which plan a tier costs.
 *
 * Kept in sync with `packages/providers/src/music/membership.ts`. It is
 * duplicated rather than imported because this file is bundled into the
 * sandboxed preload, which cannot resolve workspace packages at runtime.
 */
export const membershipLevels = ['free', 'vip', 'svip'] as const

export type Membership = (typeof membershipLevels)[number]

export const DEFAULT_MEMBERSHIP: Membership = 'free'

export function isMembership(value: unknown): value is Membership {
  return typeof value === 'string' && (membershipLevels as readonly string[]).includes(value)
}

/** Ladder position; higher is stronger. */
export function membershipRank(level: Membership): number {
  switch (level) {
    case 'free':
      return 0
    case 'vip':
      return 1
    case 'svip':
      return 2
  }
}

/** True when holding `held` is enough to satisfy `needed`. */
export function meetsMembership(held: Membership | null | undefined, needed: Membership): boolean {
  return membershipRank(held ?? DEFAULT_MEMBERSHIP) >= membershipRank(needed)
}

/**
 * How often a renewal contract charges.
 *
 * Kept in sync with `packages/providers/src/music/account.ts`, duplicated for the
 * same reason as the ladder above: this file is bundled into the sandboxed
 * preload, which cannot resolve workspace packages at runtime.
 */
export const renewalPeriods = ['month', 'quarter', 'year'] as const

export type RenewalPeriod = (typeof renewalPeriods)[number]

export function isRenewalPeriod(value: unknown): value is RenewalPeriod {
  return typeof value === 'string' && (renewalPeriods as readonly string[]).includes(value)
}
