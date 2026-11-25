/**
 * QQ's pay flags → the shared plan ladder.
 *
 * `payplay` is the flag that gates playback, and its *value* is the plan: 1 for
 * a green diamond, 2 for a super member. Reading it as a boolean — the old
 * behaviour — flattened the two plans into one, which is why a super-member
 * track and a green-diamond track looked identical in the UI.
 */

import { describe, expect, it } from 'vitest'
import {
  membershipFromPay,
  membershipFromPlayValue,
  membershipFromUserInfo,
} from '../../../packages/providers/src/qqmusic/membership'

describe('membershipFromPlayValue', () => {
  it('treats zero and negatives as free', () => {
    expect(membershipFromPlayValue(0)).toBe('free')
    expect(membershipFromPlayValue(-1)).toBe('free')
    expect(membershipFromPlayValue(null)).toBe('free')
  })

  it('reads 1 as a green diamond and 2 or more as a super member', () => {
    expect(membershipFromPlayValue(1)).toBe('vip')
    expect(membershipFromPlayValue(2)).toBe('svip')
    expect(membershipFromPlayValue(3)).toBe('svip')
  })
})

describe('membershipFromPay', () => {
  it('is free when there is no pay block', () => {
    expect(membershipFromPay(undefined)).toBe('free')
    expect(membershipFromPay({})).toBe('free')
  })

  it('lets a limited-time free window override the gate', () => {
    expect(membershipFromPay({ payplay: 1, time_free: 1 })).toBe('free')
  })

  it('reads the classic and the newer key spellings', () => {
    expect(membershipFromPay({ payplay: 1 })).toBe('vip')
    expect(membershipFromPay({ pay_play: 1 })).toBe('vip')
    expect(membershipFromPay({ pay_play: 2 })).toBe('svip')
  })

  it('keeps a purchased album out of the subscription ladder', () => {
    expect(membershipFromPay({ payplay: 1, payalbum: 1 })).toBe('free')
    expect(membershipFromPay({ payplay: 1, payalbumprice: 200 })).toBe('free')
  })
})

describe('membershipFromUserInfo', () => {
  it('is free for an empty payload', () => {
    expect(membershipFromUserInfo(undefined)).toBe('free')
    expect(membershipFromUserInfo({})).toBe('free')
  })

  it('reads numeric levels', () => {
    expect(membershipFromUserInfo({ vipLevel: 1 })).toBe('vip')
    expect(membershipFromUserInfo({ vipLevel: 2 })).toBe('svip')
    expect(membershipFromUserInfo({ vipLevel: 0 })).toBe('free')
  })

  it('prefers the super-member flag over the green-diamond one', () => {
    // A super member is also a green diamond, so both flags are usually set.
    expect(membershipFromUserInfo({ isVip: true, isSuperVip: true })).toBe('svip')
    expect(membershipFromUserInfo({ is_vip: 1, is_svip: 1 })).toBe('svip')
  })

  it('reads a nested vip block', () => {
    expect(membershipFromUserInfo({ data: { vip: { isVip: true } } })).toBe('vip')
    expect(membershipFromUserInfo({ data: { vipInfo: { isSuperVip: true } } })).toBe('svip')
  })
})
