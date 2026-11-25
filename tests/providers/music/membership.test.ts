/**
 * The membership ladder.
 *
 * A single "paid or not" flag cannot describe reality: QQ streams 320 kbps to a
 * green-diamond member and Hi-Res to a super member, and a quality picker that
 * cannot tell those apart is the one thing listeners complain about. These tests
 * pin the three-level ladder, its aliases, and the comparison helpers the picker
 * and the badges both lean on.
 */

import { describe, expect, it } from 'vitest'
import {
  compareMembership,
  DEFAULT_MEMBERSHIP,
  isMembership,
  meetsMembership,
  membershipInfo,
  membershipLevels,
  membershipRank,
  normalizeMembership,
  requiresMembership,
} from '../../../packages/providers/src/music/membership'

describe('membership ladder', () => {
  it('orders free below vip below svip', () => {
    expect(membershipRank('free')).toBeLessThan(membershipRank('vip'))
    expect(membershipRank('vip')).toBeLessThan(membershipRank('svip'))
    expect(compareMembership('svip', 'vip')).toBeGreaterThan(0)
  })

  it('accepts the canonical levels only', () => {
    for (const level of membershipLevels)
      expect(isMembership(level)).toBe(true)
    expect(isMembership('required')).toBe(false)
    expect(isMembership(null)).toBe(false)
  })

  it('defaults to the guest tier', () => {
    expect(DEFAULT_MEMBERSHIP).toBe('free')
    expect(membershipInfo.free.label).toBe('Free')
  })
})

describe('normalizeMembership', () => {
  it('reads provider plan names', () => {
    expect(normalizeMembership('VIP')).toBe('vip')
    expect(normalizeMembership('绿钻')).toBe('vip')
    expect(normalizeMembership('豪华绿钻')).toBe('vip')
    expect(normalizeMembership('超级会员')).toBe('svip')
    expect(normalizeMembership('Super VIP')).toBe('svip')
    expect(normalizeMembership('supervip')).toBe('svip')
  })

  it('is insensitive to spaces, dashes and underscores', () => {
    expect(normalizeMembership('super_vip')).toBe('svip')
    expect(normalizeMembership('super-vip')).toBe('svip')
    expect(normalizeMembership('  VIP  ')).toBe('vip')
  })

  it('rejects anything unknown instead of guessing', () => {
    expect(normalizeMembership('platinum')).toBeNull()
    expect(normalizeMembership('')).toBeNull()
    expect(normalizeMembership(1)).toBeNull()
  })
})

describe('meetsMembership', () => {
  it('lets a stronger plan satisfy a weaker requirement', () => {
    expect(meetsMembership('svip', 'vip')).toBe(true)
    expect(meetsMembership('vip', 'vip')).toBe(true)
    expect(meetsMembership('vip', 'svip')).toBe(false)
  })

  it('treats an unknown plan as a guest', () => {
    expect(meetsMembership(null, 'vip')).toBe(false)
    expect(meetsMembership(undefined, 'free')).toBe(true)
  })
})

describe('requiresMembership', () => {
  it('is false for free tracks and true for every paid tier', () => {
    expect(requiresMembership('free')).toBe(false)
    expect(requiresMembership(null)).toBe(false)
    expect(requiresMembership('vip')).toBe(true)
    expect(requiresMembership('svip')).toBe(true)
  })
})
