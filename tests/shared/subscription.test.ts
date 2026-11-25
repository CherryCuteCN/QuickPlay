/**
 * What the account row says about a plan's lifetime.
 *
 * Two separate lines, and each may be unknown. The page must be able to tell
 * "expires on X" / "already expired on X" / "no date given" apart, and the same
 * for renewal — a row that guesses either way tells a listener their plan ended
 * or stopped renewing when the platform simply did not say.
 *
 * The renewal line deliberately stops at the contract itself: it says whether the
 * plan renews and on what cycle, and says nothing about the payment channel. QQ
 * Music never discloses that, and naming the wrong app would send a listener to
 * cancel somewhere that holds no contract.
 */

import { describe, expect, it } from 'vitest'
import { subscriptionLines } from '../../app/utils/subscription'

const NOW = Date.parse('2026-11-25T00:00:00Z')

describe('subscriptionLines: expiry', () => {
  it('reports a future end date as an expiry, not an expiration', () => {
    expect(subscriptionLines({ membership: 'vip', expiresAt: NOW + 1000 }, NOW).expiry)
      .toEqual({ at: NOW + 1000, expired: false })
  })

  it('marks a past end date as already expired', () => {
    // QQ keeps reporting a plan for a while after it lapses; showing the date
    // without saying it passed would imply an active subscription.
    expect(subscriptionLines({ membership: 'vip', expiresAt: NOW - 1000 }, NOW).expiry)
      .toEqual({ at: NOW - 1000, expired: true })
  })

  it('treats a missing or unusable date as "not reported", never as today', () => {
    // This crosses an IPC boundary: a main process built before these facts
    // existed sends an object with no date key. `Intl.DateTimeFormat().format(
    // undefined)` renders *today*, so a paid plan would claim to expire the day
    // the listener looked at it.
    expect(subscriptionLines({ membership: 'vip' }, NOW).expiry).toBeNull()
    expect(subscriptionLines({ membership: 'vip', expiresAt: undefined }, NOW).expiry).toBeNull()
    expect(subscriptionLines({ membership: 'vip', expiresAt: Number.NaN }, NOW).expiry).toBeNull()
    expect(subscriptionLines({ membership: 'vip', expiresAt: 0 }, NOW).expiry).toBeNull()
  })
})

describe('subscriptionLines: renewal', () => {
  it('carries the period so the sentence can name the contract', () => {
    // A real account is on a quarterly contract (`purchaseMonth: "3"`); calling
    // that 连续包月 would understate the next charge threefold.
    expect(subscriptionLines({ membership: 'svip', autoRenew: true, renewPeriod: 'quarter' }, NOW).renewal)
      .toEqual({ enabled: true, period: 'quarter' })
  })

  it('reports a cancelled renewal', () => {
    expect(subscriptionLines({ membership: 'vip', autoRenew: false }, NOW).renewal)
      .toEqual({ enabled: false, period: null })
  })

  it('says nothing when the platform did not disclose a contract', () => {
    expect(subscriptionLines({ membership: 'svip', autoRenew: null }, NOW).renewal).toBeNull()
    expect(subscriptionLines({ membership: 'svip' }, NOW).renewal).toBeNull()
  })

  it('drops a period it does not recognise instead of guessing', () => {
    // An unknown cycle would be labelled with the wrong contract.
    const lines = subscriptionLines({ membership: 'svip', autoRenew: true, renewPeriod: 'week' as never }, NOW)
    expect(lines.renewal).toEqual({ enabled: true, period: null })
  })

  it('never reports a payment channel', () => {
    // Pinned as an absence: the row must not grow a channel field, because the
    // data to fill it truthfully does not exist.
    const lines = subscriptionLines({ membership: 'svip', autoRenew: true }, NOW)
    expect(lines.renewal).not.toHaveProperty('channel')
  })
})

describe('subscriptionLines: guest', () => {
  it('says nothing at all for a free account', () => {
    expect(subscriptionLines({ membership: 'free', expiresAt: NOW + 1000, autoRenew: true }, NOW))
      .toEqual({ expiry: null, renewal: null })
  })
})
