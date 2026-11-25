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

import { asNumber, asString, type Json } from './util'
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
 * Read the *account's* plan out of a `vip_login_base` payload.
 *
 * This endpoint's field names are crossed, and getting the mapping wrong is
 * exactly how a super member reads as `free` or as a plain green diamond:
 *
 * | field              | meaning                                        |
 * |--------------------|------------------------------------------------|
 * | `identity.HugeVip` | super member (超级会员) — the top plan         |
 * | `svip`             | luxury green diamond (豪华绿钻) — despite the  |
 * |                    | name, NOT a super membership                   |
 * | `identity.vip`     | green diamond (绿钻)                           |
 * | `identity.eight`   | eight-platform member (八平台会员)             |
 * | `identity.twelve`  | twelve-platform member (十二平台会员)          |
 * | `identity.level`   | loyalty tier (LV1–LV8), NOT the plan           |
 *
 * The loyalty level is deliberately ignored: it exists at every plan, so reading
 * it as a plan tier is what makes a level-6 green diamond look like a super
 * member and a level-1 super member look like a green diamond.
 *
 * Expiry is treated as evidence only when the payload reports one: an expired
 * plan with a stale flag must not keep unlocking tiers, but a live flag with no
 * expiry must still count.
 */
export function membershipFromVipInfo(payload: Json | undefined): Membership {
  if (!payload)
    return DEFAULT_MEMBERSHIP
  const info = asBlock(payload)
  const identity = asBlock(info.identity)

  // Expiry is only consulted where the payload actually reports one. A flag with
  // no end date is "still active", not "expired" — and a `0`/empty string means
  // the payload said nothing, which is not the same as a lapsed plan.
  const now = Date.now()

  if (active(identity.HugeVip, asString(identity.HugeVipEnd), now))
    return 'svip'
  // The eight/twelve-platform packages are sold on top of a super membership, so
  // they name the same plan even when the HugeVip flag is missing.
  if (active(identity.eight, asString(identity.eightEnd), now) || active(identity.twelve, asString(identity.twelveEnd), now))
    return 'svip'
  if (active(info.svip, asString(info.send), now))
    return 'vip'
  if (active(identity.vip, null, now))
    return 'vip'
  // A trial membership grants the same streaming rights while it lasts.
  if (active(identity.ExVip, null, now) || active(identity.ExpVip, null, now))
    return 'vip'
  return DEFAULT_MEMBERSHIP
}

/** True when a flag is set and the plan it names has not lapsed. */
function active(flag: unknown, end: string | null, now: number): boolean {
  if (!truthy(flag))
    return false
  if (!end)
    return true
  const expiresAt = Date.parse(end)
  // An unparseable date is treated as "no expiry reported" rather than expired:
  // suppressing a live plan is worse than showing an expired one.
  return Number.isNaN(expiresAt) || expiresAt > now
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
