/**
 * Which membership tier a service can require before it serves a stream.
 *
 * A single "paid or not" flag is not enough to describe reality: services gate
 * quality behind *different* plans. QQ Music streams 320 kbps to a luxury
 * (green diamond) subscriber and Hi-Res to a super member, so a boolean cannot
 * say *why* a rung is out of reach — and a quality picker that cannot say that
 * is the one thing users complain about. `free` is the guest tier; every
 * provider maps its own plan names onto this three-level ladder.
 */

export const membershipLevels = ['free', 'vip', 'svip'] as const

export type Membership = (typeof membershipLevels)[number]

/** The tier a listener without any plan holds. */
export const DEFAULT_MEMBERSHIP: Membership = 'free'

export interface MembershipInfo {
  level: Membership
  /** English label. UI layers translate it; no locale lives in this package. */
  label: string
  /** Position on the ladder; higher is stronger. */
  rank: number
}

export const membershipInfo: Record<Membership, MembershipInfo> = {
  free: { level: 'free', label: 'Free', rank: 0 },
  vip: { level: 'vip', label: 'VIP', rank: 1 },
  svip: { level: 'svip', label: 'Super VIP', rank: 2 },
}

/**
 * Every word a provider, an API payload, or a UI is known to use for each plan.
 *
 * Compared after lowercasing and stripping spaces, `_` and `-`, so
 * `Super VIP`, `super_vip` and `supervip` are the same entry.
 */
const MEMBERSHIP_ALIASES: Record<Membership, readonly string[]> = {
  free: ['free', 'guest', 'none', 'anonymous', 'basic', '免费'],
  vip: [
    'vip',
    'paid',
    'required',
    'member',
    'premium',
    'green',
    'greendiamond',
    'luxury',
    'luxurydiamond',
    '绿钻',
    '豪华绿钻',
  ],
  svip: ['svip', 'supervip', 'super', 'supreme', 'annual', '超级会员', '年度会员'],
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, '')
}

const ALIAS_INDEX: ReadonlyMap<string, Membership> = new Map(
  membershipLevels.flatMap(level => [
    [level, level] as const,
    ...MEMBERSHIP_ALIASES[level].map(alias => [normalizeKey(alias), level] as const),
  ]),
)

/** True when `value` is already a canonical level. */
export function isMembership(value: unknown): value is Membership {
  return typeof value === 'string' && (membershipLevels as readonly string[]).includes(value)
}

/** Resolves any known spelling onto the ladder; null for anything else. */
export function normalizeMembership(value: unknown): Membership | null {
  if (typeof value !== 'string')
    return null
  const key = normalizeKey(value)
  return key === '' ? null : (ALIAS_INDEX.get(key) ?? null)
}

/** Ladder position; use with `sort` to order plans. */
export function membershipRank(membership: Membership): number {
  return membershipInfo[membership].rank
}

/** Compares two plans: negative when `left` is weaker. */
export function compareMembership(left: Membership, right: Membership): number {
  return membershipRank(left) - membershipRank(right)
}

/** True when `held` is strong enough to satisfy `needed`. */
export function meetsMembership(held: Membership | null | undefined, needed: Membership): boolean {
  if (!held)
    return needed === 'free'
  return compareMembership(held, needed) >= 0
}

/**
 * True when a level is a paid one.
 *
 * This is the song-level gate ("this track needs a membership to play"), not a
 * quality gate: which *plan* a rung needs travels with the rung itself.
 */
export function requiresMembership(membership: Membership | null | undefined): boolean {
  return membership !== null && membership !== undefined && membership !== 'free'
}
