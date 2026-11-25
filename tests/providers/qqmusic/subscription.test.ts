/**
 * The account's plan, its end date, and whether it renews.
 *
 * Three facts, and the two optional ones must stay distinguishable: "no end
 * date reported" is not "expired", and "renewal not disclosed" is not "will
 * lapse". A settings row shows a date and a renewal line, so getting either
 * conflation wrong tells a listener their subscription ended when it did not.
 *
 * The date parser is pinned separately: QQ reports Beijing wall-clock strings
 * with no zone, so the machine's own time zone must not move a paid plan's end.
 */

import { describe, expect, it } from 'vitest'
import {
  parseVipDate,
  subscriptionFromVipInfo,
} from '../../../packages/providers/src/qqmusic/membership'

/** 2030-01-01 23:59:59.999 in Beijing time. */
const END_OF_2030_01_01 = Date.parse('2030-01-01T23:59:59.999+08:00')

describe('subscriptionFromVipInfo', () => {
  it('is the guest answer for an empty payload', () => {
    expect(subscriptionFromVipInfo(undefined)).toEqual({ membership: 'free', expiresAt: null, autoRenew: null, renewPeriod: null })
    expect(subscriptionFromVipInfo({})).toEqual({ membership: 'free', expiresAt: null, autoRenew: null, renewPeriod: null })
  })

  it('reports a super member with the end date its own flag names', () => {
    const subscription = subscriptionFromVipInfo({
      identity: { HugeVip: 1, HugeVipEnd: '2030-01-01', vip: 1, overdate: '2031-01-01' },
    })

    expect(subscription.membership).toBe('svip')
    // The super membership's date, not the green diamond's.
    expect(subscription.expiresAt).toBe(END_OF_2030_01_01)
  })

  it('reports a green diamond with the top-level `send` date', () => {
    const subscription = subscriptionFromVipInfo({ svip: 1, send: '2030-01-01', identity: { HugeVip: 0 } })

    expect(subscription).toMatchObject({ membership: 'vip', expiresAt: END_OF_2030_01_01 })
  })

  it('leaves the end date unknown when the payload reports none', () => {
    // An open-ended package and a hidden date look the same; claiming either
    // "expired" or a fabricated date would be wrong.
    expect(subscriptionFromVipInfo({ identity: { vip: 1 } })).toEqual({
      membership: 'vip',
      expiresAt: null,
      autoRenew: null,
      renewPeriod: 'month',
    })
  })

  it('reads the renewal contract from the plan\'s own flag', () => {
    // The observed flags: `HugeAutoPay` for the super member, `superAutoPay`
    // for the luxury diamond. A zero flag is an explicit "will not renew".
    expect(subscriptionFromVipInfo({ identity: { HugeVip: 1 }, HugeAutoPay: 1 }).autoRenew).toBe(true)
    expect(subscriptionFromVipInfo({ identity: { HugeVip: 1 }, HugeAutoPay: 0 }).autoRenew).toBe(false)
    expect(subscriptionFromVipInfo({ identity: { vip: 1 }, superAutoPay: 1 }).autoRenew).toBe(true)
    expect(subscriptionFromVipInfo({ identity: { vip: 1 }, superAutoPay: 0 }).autoRenew).toBe(false)
  })

  it('does not read a missing renewal flag as "will lapse"', () => {
    expect(subscriptionFromVipInfo({ identity: { vip: 1 } }).autoRenew).toBeNull()
  })

  it('falls back to `userinfo.expire` seconds when no flag date exists', () => {
    const seconds = Math.floor(END_OF_2030_01_01 / 1000)
    expect(subscriptionFromVipInfo({ identity: { vip: 1 }, userinfo: { expire: seconds } }).expiresAt)
      .toBe(seconds * 1000)
  })

  it('drops a plan whose own end date has passed', () => {
    expect(subscriptionFromVipInfo({ identity: { HugeVip: 1, HugeVipEnd: '2020-01-01' } }).membership).toBe('free')
  })

  it('keeps a live green diamond when the super membership lapsed', () => {
    // The downgrade case: the super flag is stale, the diamond still runs.
    const subscription = subscriptionFromVipInfo({
      identity: { HugeVip: 1, HugeVipEnd: '2020-01-01', vip: 1, overdate: '2030-01-01' },
    })

    expect(subscription).toMatchObject({ membership: 'vip', expiresAt: END_OF_2030_01_01 })
  })

  it('unwraps the `SRFVipQuery_V2` infoMap and translates its crossed names', () => {
    // In this payload `HugeVip` is the super member and `iVipFlag` the diamond.
    const subscription = subscriptionFromVipInfo({
      infoMap: { '123456': { HugeVip: 1, HugeAutoPay: 1 } },
    })

    expect(subscription).toEqual({ membership: 'svip', expiresAt: null, autoRenew: true, renewPeriod: 'month' })
  })

  it('reads the modern flags through their crossed names', () => {
    // `HugeVip` is the super member; `iSuperVip` is only the luxury green
    // diamond, despite its spelling.
    expect(subscriptionFromVipInfo({ infoMap: { '123456': { HugeVip: 1, iSuperVip: 1 } } }).membership).toBe('svip')
    expect(subscriptionFromVipInfo({ infoMap: { '123456': { iSuperVip: 1 } } }).membership).toBe('vip')
    expect(subscriptionFromVipInfo({ infoMap: { '123456': { iVipFlag: 1 } } }).membership).toBe('vip')
  })

  it('does not read a multi-entry infoMap as this account', () => {
    // A lookup of other people's plans says nothing about the signed-in account.
    const subscription = subscriptionFromVipInfo({
      infoMap: { '111': { HugeVip: 1 }, '222': { HugeVip: 1 } },
    })

    expect(subscription.membership).toBe('free')
  })
})

describe('parseVipDate', () => {
  it('treats a bare date as valid through the end of that Beijing day', () => {
    expect(parseVipDate('2030-01-01')).toBe(END_OF_2030_01_01)
  })

  it('reads a wall-clock time as Beijing time, not the machine zone', () => {
    expect(parseVipDate('2030-01-01 12:00:00')).toBe(Date.parse('2030-01-01T12:00:00+08:00'))
    expect(parseVipDate('2030-01-01 12:00')).toBe(Date.parse('2030-01-01T12:00:00+08:00'))
  })

  it('accepts slashes and single-digit months', () => {
    expect(parseVipDate('2030/1/1')).toBe(END_OF_2030_01_01)
  })

  it('reads epoch seconds and milliseconds', () => {
    const ms = Date.parse('2030-01-01T00:00:00Z')
    expect(parseVipDate(ms)).toBe(ms)
    expect(parseVipDate(Math.floor(ms / 1000))).toBe(Math.floor(ms / 1000) * 1000)
  })

  it('is null for anything it cannot read', () => {
    expect(parseVipDate('')).toBeNull()
    expect(parseVipDate('0')).toBeNull()
    expect(parseVipDate('soon')).toBeNull()
    expect(parseVipDate(null)).toBeNull()
  })
})

describe('billing period', () => {
  it('comes from the annual flag, which is QQ\'s own "is this yearly" bit', () => {
    // The MSDK reference documents `year` as 「是否年费，(0否, 1是)」.
    expect(subscriptionFromVipInfo({ identity: { vip: 1, yearflag: 1 } }).renewPeriod).toBe('year')
    expect(subscriptionFromVipInfo({ identity: { vip: 1, yearflag: 0 } }).renewPeriod).toBe('month')
    expect(subscriptionFromVipInfo({ infoMap: { '1': { iVipFlag: 1, iYearFlag: 1 } } }).renewPeriod).toBe('year')
  })

  it('does not come from `purchaseMonth`', () => {
    // The trap: `purchaseMonth` is the month count of *one* purchase, not the
    // billing cycle. A real account reports 3 while holding 406 days of diamond
    // time, because QQ lets purchases stack toward a year. Reading it as a cycle
    // labelled a yearly subscriber 连续包季.
    const withPurchaseMonths = (months: string) =>
      subscriptionFromVipInfo({ identity: { vip: 1, yearflag: 0, purchaseMonth: months } })

    for (const months of ['1', '3', '6', '12', '24'])
      expect(withPurchaseMonths(months).renewPeriod).toBe('month')
  })

  it('reads each plan\'s own annual flag, not one shared flag', () => {
    // On a real account the super membership is monthly while the diamond is
    // yearly. A single global flag would mislabel whichever it did not match.
    const payload = {
      svip: 1,
      send: '2030-01-01',
      identity: { vip: 1, yearflag: 1, HugeVip: 1, HugeVipEnd: '2030-01-01', HugeYearFlag: 0 },
    }
    // The super membership is the higher plan, so it wins — and it is monthly.
    expect(subscriptionFromVipInfo(payload).renewPeriod).toBe('month')
  })
})
