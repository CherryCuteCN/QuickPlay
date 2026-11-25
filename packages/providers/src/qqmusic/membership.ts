/**
 * Map a QQ Music `pay` object onto the shared membership ladder.
 *
 * Classic search uses `payplay` / `paytrackmouth`. Newer detail payloads use
 * `pay_play` / `pay_month`. `paytrackmouth` marks the monthly catalog, but a
 * track only needs a plan to listen when playback itself is paid
 * (`payplay`). A digital album (`payalbum` / `payalbumprice`) is a purchase, so
 * it stays `free` here — buying a single is not a subscription.
 *
 * The numeric value of `play` is the plan QQ demands:
 *
 * | value | meaning                                                |
 * |-------|--------------------------------------------------------|
 * | 0     | anyone can stream it                                   |
 * | 1     | a green diamond (luxury) subscription                  |
 * | 2     | a super member (超级会员) plan — 24-bit masters, etc.  |
 *
 * Unknown non-zero values are treated as the weakest paid tier rather than the
 * strongest: over-stating the gate would lock a track a VIP can actually hear.
 */

import { asNumber, type Json } from './util'
import { DEFAULT_MEMBERSHIP, type Membership } from '../music/membership'

/** Plan a `pay` flag value names. */
export function membershipFromPlayValue(value: number | null): Membership {
  if (value === null || value <= 0)
    return DEFAULT_MEMBERSHIP
  if (value >= 2)
    return 'svip'
  return 'vip'
}

export function membershipFromPay(pay: Json | undefined): Membership {
  if (!pay)
    return 'free'
  // A limited-time free window overrides the gate: the track streams for free
  // while it lasts, whatever the paid flags say.
  if (flag(pay, 'time_free', 'timefree') > 0)
    return 'free'
  const play = flag(pay, 'payplay', 'pay_play')
  if (play <= 0)
    return 'free'
  const album = flag(pay, 'payalbum', 'pay_album')
  const albumPrice = flag(pay, 'payalbumprice', 'price_album', 'pricealbum')
  if (album > 0 || albumPrice > 0)
    return 'free'
  return membershipFromPlayValue(play)
}

/**
 * Read the *account's* plan out of a user-info payload.
 *
 * QQ answers with nested `vip` / `vipInfo` blocks whose key names have drifted
 * across login types, so every spelling is tried and anything unrecognised
 * falls back to `free`. Being wrong here only costs a "requires VIP" badge on a
 * tier the vkey probe will mark unreachable anyway.
 */
export function membershipFromUserInfo(payload: Json | undefined): Membership {
  if (!payload)
    return 'free'
  const blocks = [
    payload,
    asBlock(payload.data),
    asBlock(payload.vip),
    asBlock(payload.vipInfo),
    asBlock(payload.vipinfo),
    asBlock(asBlock(payload.data).vip),
    asBlock(asBlock(payload.data).vipInfo),
  ]
  let best: Membership = 'free'
  for (const block of blocks) {
    const level = planOf(block)
    if (level === 'svip')
      return 'svip'
    if (level === 'vip')
      best = 'vip'
  }
  return best
}

/** The strongest plan one flat block names, judged by its flags. */
function planOf(block: Json): Membership {
  // Numeric levels first: they carry the distinction between the two plans.
  for (const key of ['vipLevel', 'vip_level', 'vipType', 'vip_type', 'level']) {
    const value = asNumber(block[key])
    if (value === null)
      continue
    if (value >= 2)
      return 'svip'
    if (value === 1)
      return 'vip'
  }
  // Then the flags. A super member is also a green diamond, so both are usually
  // set at once; the super-member keys win or every super member reads as VIP.
  for (const key of ['isSuperVip', 'is_super_vip', 'superVip', 'super_vip', 'isSvip', 'is_svip', 'isSuperMember', 'is_super_member']) {
    if (truthy(block[key]))
      return 'svip'
  }
  for (const key of ['isVip', 'is_vip', 'vip', 'isGreenVip', 'is_green_vip', 'greenVip', 'green_vip', 'isMember', 'is_member']) {
    if (truthy(block[key]))
      return 'vip'
  }
  return 'free'
}

/** Reads a flag that may arrive as a boolean, a number, or a numeric string. */
function truthy(value: unknown): boolean {
  if (value === true)
    return true
  if (value === false || value === null || value === undefined)
    return false
  const numeric = asNumber(value)
  return numeric !== null && numeric > 0
}

function asBlock(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}
}

function flag(pay: Json, ...keys: string[]): number {
  for (const key of keys) {
    const value = asNumber(pay[key])
    if (value !== null)
      return value
  }
  return 0
}
