/**
 * The signed-in account's plan, its end date, and whether it renews.
 *
 * Which tiers QQ will serve depends on the listener's subscription, so the
 * quality menu cannot be built without knowing it — and a settings screen also
 * has to say how long the plan lasts and whether it continues by itself.
 *
 * The plan does **not** live in the login profile. `music.UserInfo.userInfoServer
 * / GetLoginUserInfo` answers only the display name and avatar — it carries no
 * membership field at all, which is why reading a plan out of it always yielded
 * `free`, super members included.
 *
 * Two endpoints report a subscription:
 *
 * 1. `userInfo.VipQueryServer / SRFVipQuery_V2` — the modern query. It is the
 *    only one known to report a renewal contract (`iAutoPay`), so it is tried
 *    first; its field names are crossed the other way round from
 *    `vip_login_base`, and `../membership` normalizes that away.
 * 2. `VipLogin.VipLoginInter / vip_login_base` — the older endpoint, and the one
 *    that reliably carries an end date. Used when the modern call fails (it is
 *    sign-gated on some platforms) *or* when the modern answer reads as `free`:
 *    under-reporting a paid plan locks tiers the listener paid for, while an
 *    extra request on a genuinely free account costs nothing.
 *
 * Both payload shapes are parsed in `../membership`; this module only issues the
 * requests.
 */

import { cgi, type QQRequestContext } from '../http'
import { FREE_SUBSCRIPTION, type AccountSubscription } from '../../../packages/providers/src/music/account'
import { subscriptionFromVipInfo } from '../membership'
import { asObject } from '../util'

/**
 * The subscription behind the current credential, as reported upstream.
 *
 * Throws when both lookups fail, so callers that cache the answer can tell a
 * transient failure apart from a genuinely free account. Prefer
 * {@link getAccountSubscription} unless you handle that distinction.
 */
export async function fetchAccountSubscription(
  ctx: QQRequestContext,
  now = Date.now(),
): Promise<AccountSubscription> {
  const uin = ctx.credential?.uin
  if (!uin || !ctx.credential?.musickey)
    return FREE_SUBSCRIPTION

  const modern = await requestSubscription(
    ctx,
    { module: 'userInfo.VipQueryServer', method: 'SRFVipQuery_V2', param: { uin_list: [uin] } },
    now,
  )
  // The modern answer can stand alone only when it is *complete*: it must name a
  // plan, its end date, and — when the plan renews — the billing period.
  //
  // That last condition is the one that matters here. `SRFVipQuery_V2` reports
  // the renewal flag but carries no `purchaseMonth`, so on a real account it
  // knows the contract renews and not how often. Returning it early would drop
  // the period and render "自动续费" where "连续包季" is the true answer, so the
  // legacy endpoint is consulted whenever the period is still missing.
  if (modern && complete(modern))
    return modern

  const legacy = await requestSubscription(
    ctx,
    { module: 'VipLogin.VipLoginInter', method: 'vip_login_base', param: {} },
    now,
  )
  if (!modern || modern.membership === 'free')
    return legacy ?? modern ?? FREE_SUBSCRIPTION
  if (!legacy || legacy.membership !== modern.membership)
    return modern
  // Same plan on both sides, so the two answers describe one subscription and a
  // fact missing from one may be borrowed from the other. In practice each owns
  // something the other lacks: the modern shape reports the renewal flag but no
  // `purchaseMonth`, while the legacy shape reports the period but no flag.
  const autoRenew = modern.autoRenew ?? legacy.autoRenew
  return {
    membership: modern.membership,
    expiresAt: modern.expiresAt ?? legacy.expiresAt,
    autoRenew,
    // A period only describes a live contract; pairing a stale `purchaseMonth`
    // with a cancelled renewal would claim charges that no longer happen.
    renewPeriod: autoRenew ? (modern.renewPeriod ?? legacy.renewPeriod) : null,
  }
}

/**
 * True when one endpoint's answer needs nothing from the other.
 *
 * A plan that does not renew has no period to report, so its absence is not a
 * gap; a plan that does renew is complete once it names the period — which the
 * yearly flag supplies on its own, so one endpoint is normally enough.
 */
function complete(subscription: AccountSubscription): boolean {
  if (subscription.membership === 'free' || subscription.expiresAt === null)
    return false
  return subscription.autoRenew !== true || subscription.renewPeriod !== null
}

/** One endpoint's answer, `null` when the call itself failed. */
async function requestSubscription(
  ctx: QQRequestContext,
  call: { module: string, method: string, param: unknown },
  now: number,
): Promise<AccountSubscription | null> {
  try {
    const data = await cgi(ctx, call, { platform: 'web' })
    return subscriptionFromVipInfo(asObject(data), now)
  }
  catch {
    return null
  }
}

/**
 * The plan behind the current credential, `free` when signed out or when the
 * lookup fails.
 *
 * Never throws: a plan lookup that fails must degrade to the guest tier rather
 * than break playback, and the vkey probe still tells us what really streams.
 */
export async function getAccountMembership(ctx: QQRequestContext): Promise<AccountSubscription['membership']> {
  return (await getAccountSubscription(ctx)).membership
}

/**
 * The plan, its end date, and its renewal state, `free` when signed out or when
 * the lookup fails.
 *
 * Only the plan degrades on failure; the two optional facts stay `null`, which
 * is how a settings screen tells "we could not ask" apart from "it expires
 * tomorrow" and "it will not renew".
 */
export async function getAccountSubscription(
  ctx: QQRequestContext,
  now = Date.now(),
): Promise<AccountSubscription> {
  try {
    return await fetchAccountSubscription(ctx, now)
  }
  catch {
    return FREE_SUBSCRIPTION
  }
}
