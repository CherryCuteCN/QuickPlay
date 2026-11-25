/**
 * A signed-in account's plan, as every provider reports it.
 *
 * The ladder in `./membership` says *which* plan an account holds; this says
 * how long it lasts and whether it renews itself. Those are the facts a settings
 * screen needs to answer "am I still subscribed, and will it charge me again",
 * and both are optional: platforms differ in what they disclose, and a missing
 * answer must read as unknown rather than as "expired" or "cancelled".
 *
 * What is deliberately *not* modelled is the payment channel. QQ Music keeps it
 * out of every payload its VIP endpoints return — `sVendor` and `sPayWayDetail`
 * arrive as empty strings, and the only channel-adjacent value is an
 * undocumented `iPayWay` code with no published enum anywhere. Rather than ship
 * a lookup table built from guesses, the app says "auto-renews" and lets the
 * listener check the channel where they actually pay.
 */

import type { Membership } from './membership'
import type { ProviderId } from './model'

/**
 * How often a renewal contract charges.
 *
 * QQ sells continuous monthly (连续包月), quarterly and yearly contracts, and the
 * difference matters: the settings row names the cycle so a listener knows how
 * often the next charge lands.
 */
export const renewalPeriods = ['month', 'quarter', 'year'] as const

export type RenewalPeriod = (typeof renewalPeriods)[number]

export function isRenewalPeriod(value: unknown): value is RenewalPeriod {
  return typeof value === 'string' && (renewalPeriods as readonly string[]).includes(value)
}

export interface AccountSubscription {
  /** Plan the account holds right now; `free` when it holds none. */
  membership: Membership
  /**
   * Epoch milliseconds at which the held plan lapses.
   *
   * `null` is "the platform did not report an end date", which is not the same
   * as "already ended" — a payload that omits the field and a plan with no
   * fixed term both land here, and neither may be painted as expired.
   */
  expiresAt: number | null
  /**
   * True when the plan renews by itself (continuous subscription, 连续包月),
   * false when it will simply lapse, `null` when the payload says nothing.
   *
   * A platform that never reports the flag is common, so `false` is only ever
   * returned when the account payload explicitly said "not renewing".
   */
  autoRenew: boolean | null
  /** Billing period of the renewal contract; `null` when not reported. */
  renewPeriod: RenewalPeriod | null
}

/**
 * One provider's answer about the signed-in account.
 *
 * Carries `provider` for the same reason every catalog entity does: a plan
 * read from one platform means nothing on another, and a settings row that
 * mixes them up would badge the wrong account.
 */
export interface AccountStatus extends AccountSubscription {
  provider: ProviderId
}

/** The guest answer: no plan, no end date, and no renewal to report. */
export const FREE_SUBSCRIPTION: AccountSubscription = {
  membership: 'free',
  expiresAt: null,
  autoRenew: null,
  renewPeriod: null,
}

/**
 * True when the subscription still grants its plan at `now`.
 *
 * An un-reported end date counts as still active: a lifetime or open-ended plan
 * and a hidden date look identical in the payload, and refusing a plan because
 * its end was not reported is the louder mistake.
 */
export function subscriptionActive(subscription: AccountSubscription, now = Date.now()): boolean {
  if (subscription.membership === 'free')
    return false
  return subscription.expiresAt === null || subscription.expiresAt > now
}
