// Turn an account's subscription into what a settings row shows.
//
// The provider layer reports the plan, when it ends, and whether it renews. This
// decides how those facts read on screen; the wording lives in the locale files
// because this package has no copy of its own.
//
// It does not say *where* the renewal is charged. QQ Music does not disclose that
// in any payload its VIP endpoints return, and a wrong channel would tell a
// listener to cancel in an app that holds no contract — so the row stops at
// "auto-renews" and leaves the channel to the place the listener actually pays.

import type { Membership, RenewalPeriod } from '@quickplay/providers'

/**
 * The part of an account status these notes are built from.
 *
 * The optional fields are on purpose: this crosses an IPC boundary, so a main
 * process built before these facts existed sends a status with most keys
 * missing at all. Typing them as required would make the compiler vouch for a
 * payload the runtime does not guarantee.
 */
export interface SubscriptionSummary {
  membership: Membership
  /** End of the held plan, epoch ms; absent or `null` when not reported. */
  expiresAt?: number | null
  /** Renewal contract; absent or `null` when the platform did not disclose one. */
  autoRenew?: boolean | null
  /** Billing period of the renewal; absent or `null` when not reported. */
  renewPeriod?: RenewalPeriod | null
}

/**
 * How one account's subscription reads on screen.
 *
 * Two lines, because they answer two different questions and a single joined
 * string made "when does it end" compete with "will it charge me again". Both
 * are `null` when there is nothing truthful to say.
 */
export interface SubscriptionLines {
  /**
   * The end date, with whether it has already passed. `null` when the platform
   * reported no date — which must not be rendered as "expiring today".
   */
  expiry: { at: number, expired: boolean } | null
  /**
   * Whether the plan renews by itself, and on what cycle.
   *
   * The cycle is what makes the sentence honest: a quarterly contract labelled
   * 连续包月 would understate the next charge threefold.
   */
  renewal: { enabled: boolean, period: RenewalPeriod | null } | null
}

/** The notes for one account. */
export function subscriptionLines(subscription: SubscriptionSummary, now = Date.now()): SubscriptionLines {
  // A guest has nothing to say about a plan; an "unknown" row would only suggest
  // something is missing.
  if (subscription.membership === 'free')
    return { expiry: null, renewal: null }

  const at = usableTimestamp(subscription.expiresAt)
  const expiry = at === null ? null : { at, expired: at <= now }

  // Only an explicit boolean is a renewal statement. `undefined` from an older
  // main process, and `null` from a platform that stayed silent, both mean
  // "nothing to say" — reporting either as "will not renew" is the louder error.
  const renewal = typeof subscription.autoRenew === 'boolean'
    ? {
        enabled: subscription.autoRenew,
        period: isPeriod(subscription.renewPeriod) ? subscription.renewPeriod : null,
      }
    : null

  return { expiry, renewal }
}

/** Epoch milliseconds, or null for anything that is not one. */
function usableTimestamp(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
    return null
  return value
}

function isPeriod(value: unknown): value is RenewalPeriod {
  return value === 'month' || value === 'quarter' || value === 'year'
}
