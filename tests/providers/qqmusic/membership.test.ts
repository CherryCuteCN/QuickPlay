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
  membershipFromVipInfo,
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

describe('membershipFromVipInfo', () => {
  it('is free for an empty payload', () => {
    expect(membershipFromVipInfo(undefined)).toBe('free')
    expect(membershipFromVipInfo({})).toBe('free')
  })

  it('reads `identity.HugeVip` as the super member', () => {
    // The real `vip_login_base` payload: a super member sets HugeVip, not svip.
    expect(membershipFromVipInfo({ identity: { HugeVip: 1, HugeVipEnd: '2030-01-01' } })).toBe('svip')
    // A live flag with no expiry still counts.
    expect(membershipFromVipInfo({ identity: { HugeVip: 1 } })).toBe('svip')
  })

  it('does NOT read the top-level `svip` as a super member', () => {
    // Despite the name, `svip` is the luxury green diamond on this endpoint —
    // treating it as a super membership is the original mis-read.
    expect(membershipFromVipInfo({ svip: 1, send: '2030-01-01' })).toBe('vip')
  })

  it('reads a plain green diamond', () => {
    expect(membershipFromVipInfo({ identity: { vip: 1 } })).toBe('vip')
  })

  it('ignores the loyalty level', () => {
    // `level` is LV1–LV8 and exists at every plan; reading it as a plan tier is
    // what made a level-6 green diamond look like a super member.
    expect(membershipFromVipInfo({ identity: { vip: 1, level: 8 } })).toBe('vip')
    expect(membershipFromVipInfo({ identity: { HugeVip: 1, level: 1 } })).toBe('svip')
    expect(membershipFromVipInfo({ identity: { level: 6 } })).toBe('free')
  })

  it('treats a lapsed plan as free', () => {
    expect(membershipFromVipInfo({ identity: { HugeVip: 1, HugeVipEnd: '2020-01-01 00:00:00' } })).toBe('free')
    expect(membershipFromVipInfo({ svip: 1, send: '2020-01-01' })).toBe('free')
  })

  it('counts a trial membership as a green diamond', () => {
    // `ExVip` / `ExpVip` grant the same streaming rights while they last.
    expect(membershipFromVipInfo({ identity: { ExVip: 1 } })).toBe('vip')
    expect(membershipFromVipInfo({ identity: { ExpVip: 1 } })).toBe('vip')
  })

  it('ignores unparseable and zero flags', () => {
    expect(
      membershipFromVipInfo({
        identity: { HugeVip: 0, HugeVipEnd: '', vip: 0, level: 0, eight: 0, twelve: 0 },
        svip: 0,
        send: '',
      }),
    ).toBe('free')
  })

  it('prefers the super membership over the green diamond', () => {
    expect(membershipFromVipInfo({ identity: { HugeVip: 1, vip: 1 }, svip: 1 })).toBe('svip')
  })

  it('reads a full live payload the way the account actually is', () => {
    // Shape copied from a real `vip_login_base` answer; only the flags differ.
    // This is the payload a super member gets, and it must not read as `free`.
    const superMember = {
      svip: 0,
      sstart: '',
      send: '',
      star: 0,
      ystar: 0,
      userinfo: { expire: 0, music_level: 8 },
      identity: {
        vip: 1,
        level: 8,
        yearflag: 1,
        overdate: '2030-01-01',
        eight: 0,
        twelve: 0,
        HugeVip: 1,
        HugeVipStart: '2024-01-01',
        HugeVipEnd: '2030-01-01',
        HugeYearFlag: 1,
      },
    }
    expect(membershipFromVipInfo(superMember)).toBe('svip')

    // Same shape, super flag cleared and `svip` set: a luxury green diamond.
    const luxuryGreen = {
      svip: 1,
      sstart: '2024-01-01',
      send: '2030-01-01',
      identity: { vip: 1, level: 6, yearflag: 1, overdate: '2030-01-01', HugeVip: 0, HugeVipEnd: '' },
    }
    expect(membershipFromVipInfo(luxuryGreen)).toBe('vip')
  })
})
