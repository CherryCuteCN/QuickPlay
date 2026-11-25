/**
 * A regression pin against a real signed-in payload.
 *
 * The first version of this mapping was written from community docs and got
 * three things wrong, each of which showed a plausible-but-false answer on
 * screen:
 *
 * 1. It looked for `iAutoPay`, which does not exist. The real flags are
 *    `HugeAutoPay` (super member) and `superAutoPay` (luxury diamond), so the
 *    renewal line was simply missing.
 * 2. It read `SRFVipQuery_V2`'s end dates from `identity`, but that shape keeps
 *    them at the top level (`HugeVipEnd`, `superEndTime`), so the modern answer
 *    never carried a date and the legacy endpoint silently did all the work.
 * 3. The top-level `AutoPay` looks like a boolean and is actually a bitmask (a
 *    real account returned `11264`), so reading it as one reports a live
 *    renewal contract as cancelled at random.
 *
 * The payloads below are trimmed copies of what the endpoints actually
 * returned, with only the account id removed. Everything these tests name was
 * observed, not guessed.
 */

import { describe, expect, it } from 'vitest'
import {
  parseVipDate,
  subscriptionFromVipInfo,
} from '../../../packages/providers/src/qqmusic/membership'

/** `2027-04-03 09:58:46` in Beijing time — the diamond's end in the sample. */
const DIAMOND_END = Date.parse('2027-04-03T09:58:46+08:00')
/** `2027-03-14 06:00:07` in Beijing time — the super membership's end. */
const HUGE_END = Date.parse('2027-03-14T06:00:07+08:00')

/** Field names and values observed from `vip_login_base`. */
const LEGACY = {
  svip: 1,
  sstart: '2026-02-21',
  send: '2027-04-03',
  canRenew: 1,
  star: 0,
  ystar: 0,
  mygreen: '',
  userinfo: { expire: -1, music_level: 6, context: '续费' },
  identity: {
    vip: 1,
    payway: 130,
    level: 6,
    yearflag: 1,
    overdate: '2027-04-03 09:58:46',
    eight: 1,
    eightStart: '2026-02-21',
    eightEnd: '2027-04-03',
    twelve: 0,
    twelveEnd: '',
    HugeVip: 1,
    HugeVipStart: '2026-11-10 06:00:07',
    HugeVipEnd: '2027-03-14 06:00:07',
    HugeYearFlag: 0,
    HugeYearEnd: '',
    ExVip: 0,
    ExpVip: 0,
  },
}

/** Field names and values observed from `SRFVipQuery_V2`, under its infoMap. */
const MODERN = {
  infoMap: {
    '123456789': {
      iVipFlag: 1,
      iSuperVip: 1,
      iPayWay: 130,
      iYearFlag: 1,
      ieight: 1,
      itwelve: 0,
      ExpVip: 0,
      // The per-plan renewal flags. `AutoPay: 11264` is a bitmask and must be
      // ignored — reading it as a boolean is the bug these tests guard.
      AutoPay: 11264,
      superAutoPay: 1,
      HugeAutoPay: 1,
      ffbAutoPay: 0,
      canRenew: 0,
      // Dates live at the top level of the block in this shape, not in identity.
      sOverDate: '',
      sOverDateTime: '2027-04-03 09:58:46',
      superStartTime: '2026-02-21 09:58:46',
      superEndTime: '2027-04-03 09:58:46',
      eightStartTime: '2026-02-21 09:58:46',
      eightEndTime: '2027-04-03 09:58:46',
      twelveStartTime: '',
      twelveEndTime: '',
      HugeVipStart: '2026-11-10 06:00:07',
      HugeVipEnd: '2027-03-14 06:00:07',
      HugeVip: 1,
      HugeYearStart: '',
      HugeYearEnd: '',
      HugeYearFlag: 0,
    },
  },
}

describe('real payload: legacy `vip_login_base`', () => {
  it('reads the super membership and its end date', () => {
    expect(subscriptionFromVipInfo(LEGACY, 0)).toEqual({
      membership: 'svip',
      expiresAt: HUGE_END,
      // This endpoint carries **no** renewal field of any kind — the observed
      // payload's only `*AutoPay` key is `identity.XmliteAd.VipAutoPay`, an ad
      // setting. Reporting `null` here is the honest answer, and it is the
      // reason the modern endpoint is worth asking at all.
      autoRenew: null,
      // The legacy shape carries no `purchaseMonth` on this path either.
      renewPeriod: 'month',
      // `identity.payway: 130` — the Apple in-app subscription on this account.
    })
  })
})

describe('real payload: modern `SRFVipQuery_V2`', () => {
  it('reads the same answer without depending on the legacy endpoint', () => {
    expect(subscriptionFromVipInfo(MODERN, 0)).toEqual({
      membership: 'svip',
      expiresAt: HUGE_END,
      autoRenew: true,
      // This shape reports no `purchaseMonth`, so it cannot name the contract on
      // its own — the merged answer takes the period from `vip_login_base`, which
      // is pinned by the account-membership test.
      renewPeriod: 'month',
      // `iPayWay: 130` — the Apple in-app subscription on this account, read
      // from the numeric code because `sVendor` is blank.
    })
  })

  it('reports a cancelled renewal as false, not as unknown', () => {
    // Same account, contract cancelled: the per-plan flag drops to zero while the
    // bitmask `AutoPay` keeps a non-zero value, which is exactly the trap.
    const cancelled = structuredClone(MODERN)
    const info = cancelled.infoMap['123456789'] as Record<string, unknown>
    info.HugeAutoPay = 0
    expect(subscriptionFromVipInfo(cancelled, 0).autoRenew).toBe(false)
  })

  it('does not mistake the `AutoPay` bitmask for a renewal contract', () => {
    // `AutoPay: 11264` with both per-plan flags removed says nothing at all.
    const silent = structuredClone(MODERN)
    const info = silent.infoMap['123456789'] as Record<string, unknown>
    delete info.HugeAutoPay
    delete info.superAutoPay
    expect(subscriptionFromVipInfo(silent, 0).autoRenew).toBeNull()
  })
})

describe('real payload: dated fields', () => {
  it('parses the observed date formats to the same instant', () => {
    expect(parseVipDate('2027-04-03 09:58:46')).toBe(DIAMOND_END)
    expect(parseVipDate('2027-04-03')).toBe(Date.parse('2027-04-03T23:59:59.999+08:00'))
  })

  it('treats `userinfo.expire: -1` as "not reported"', () => {
    // A real payload carries -1 meaning "not applicable"; multiplying it into a
    // timestamp would date the plan to 1969.
    const noDate = { identity: { HugeVip: 1 }, userinfo: { expire: -1 } }
    expect(subscriptionFromVipInfo(noDate, 0).expiresAt).toBeNull()
  })

  it('does not use `canRenew` as a renewal flag', () => {
    // `canRenew: 1` means "this plan may be renewed", which is true of a plan
    // that will simply lapse. Only the per-plan AutoPay flags answer the question
    // the UI asks.
    expect(subscriptionFromVipInfo({ identity: { vip: 1 }, canRenew: 1 }, 0).autoRenew).toBeNull()
  })
})

describe('real payload: plan downgrade', () => {
  it('falls back to the diamond with the diamond date when the super plan lapsed', () => {
    const lapsed = structuredClone(LEGACY)
    lapsed.identity.HugeVipEnd = '2020-01-01 00:00:00'
    expect(subscriptionFromVipInfo(lapsed)).toEqual({
      membership: 'vip',
      expiresAt: DIAMOND_END,
      autoRenew: null,
      // The fallback is the *diamond's* contract, and the diamond is yearly
      // (`yearflag: 1`) even though the super membership was not. The cycle
      // travels with the plan, which is the whole point of picking it per plan.
      renewPeriod: 'year',
    })
  })

  it('reports a lapsed diamond as free rather than an expired plan', () => {
    const lapsed = structuredClone(LEGACY)
    lapsed.identity.HugeVip = 0
    lapsed.identity.vip = 0
    lapsed.svip = 0
    lapsed.identity.eight = 0
    expect(subscriptionFromVipInfo(lapsed).membership).toBe('free')
  })
})
