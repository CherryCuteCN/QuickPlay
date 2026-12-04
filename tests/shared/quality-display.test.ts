/**
 * How a locked tier reads on screen.
 *
 * The distinction this pins is the whole reason the picker can be trusted:
 * "this song has no master", "the platform never told us", and "your plan is too
 * weak" leave a row unselectable for three different reasons, and only the last
 * one is something a listener can fix. Reporting the first for the second is the
 * misleading answer the three-state `declaredBytes` exists to prevent.
 */

import { describe, expect, it } from 'vitest'
import { findQualityTier, isActionableShortfall, lockedReasonKey, offersPlan, shortfallNoteKey, sortTiers, tierDetail } from '../../app/utils/quality'
import type { QualityOffer } from '../../packages/providers/src/music/quality'

function tier(overrides: Partial<QualityOffer> = {}): QualityOffer {
  return {
    id: 'master',
    quality: 'master',
    label: '臻品母带',
    bitrateKbps: null,
    format: 'flac',
    sampleRateHz: 192_000,
    bitDepth: 24,
    membership: 'svip',
    available: false,
    reachable: false,
    declaredBytes: null,
    ...overrides,
  }
}

describe('findQualityTier', () => {
  it('uses the platform tier ID to resolve the delivered label', () => {
    const master = tier({ id: 'jymaster', label: '超清母带' })
    const tiers = [tier(), master]

    expect(findQualityTier(tiers, 'master', 'jymaster')).toBe(master)
    expect(findQualityTier(tiers, 'master')).toBeUndefined()
  })

  it('uses the shared level only when the stream has no tier ID and the match is unique', () => {
    const master = tier()

    expect(findQualityTier([master], 'master')).toBe(master)
    expect(findQualityTier([master], 'master', 'unlisted')).toBeUndefined()
  })
})

describe('lockedReasonKey', () => {
  it('says nothing about a tier that is playing', () => {
    expect(lockedReasonKey(tier({ reachable: true, available: true }), 'svip')).toBeNull()
  })

  it('names the plan when the master has the tier and the account does not', () => {
    // The fixable case: subscribing actually unlocks this row.
    const locked = tier({ available: true, declaredBytes: 90_000_000, membership: 'svip' })
    expect(lockedReasonKey(locked, 'vip')).toBe('player.quality.locked.svip')
  })

  it('says the song has no such tier when the platform reported a zero size', () => {
    // A declared 0 is the platform saying the file does not exist. Telling the
    // listener to upgrade would be an offer the platform cannot honour.
    expect(lockedReasonKey(tier({ declaredBytes: 0 }), 'free')).toBe('player.quality.locked.missing')
  })

  it('says the reason is unknown when the platform said nothing and the plan could buy it', () => {
    // `null` is "nobody told us", which is not the same claim as "no such file".
    expect(lockedReasonKey(tier({ declaredBytes: null }), 'svip')).toBe('player.quality.locked.unknown')
  })

  it('falls back to the plan when the size is unknown and the plan cannot buy it', () => {
    expect(lockedReasonKey(tier({ declaredBytes: null, membership: 'svip' }), 'free'))
      .toBe('player.quality.locked.svip')
  })

  it('shows a completed playback check when the account already has the required plan', () => {
    const checked = tier({ streamUnavailable: true })
    expect(lockedReasonKey(checked, 'svip')).toBe('player.quality.locked.streamUnavailable')
    expect(offersPlan(checked, 'svip')).toBe(false)
  })

  it.each(['vip', 'svip'] as const)('shows the %s plan when a check fails and the account lacks it', (membership) => {
    const checked = tier({ membership, streamUnavailable: true })
    expect(lockedReasonKey(checked, 'free')).toBe(`player.quality.locked.${membership}`)
    expect(offersPlan(checked, 'free')).toBe(true)
  })

  it('separates "available but refused" from a plan gate', () => {
    // Master exists, plan covers it, and the provider still refused: regional
    // rights or a purchase-only album. Naming a plan here would be wrong.
    expect(lockedReasonKey(tier({ available: true, membership: 'free' }), 'svip'))
      .toBe('player.quality.locked.unavailable')
  })
})

describe('offersPlan', () => {
  it('advertises the plan on a tier the song actually has', () => {
    expect(offersPlan(tier({ available: true, declaredBytes: 90_000_000 }), 'free')).toBe(true)
  })

  it('does not advertise a plan on a tier the song lacks', () => {
    expect(offersPlan(tier({ declaredBytes: 0, streamUnavailable: true }), 'free')).toBe(false)
  })

  it('never advertises a plan on a free tier', () => {
    expect(offersPlan(tier({ membership: 'free', available: true }), 'free')).toBe(false)
  })
})

describe('shortfall reporting', () => {
  it('warns only about the plan', () => {
    expect(isActionableShortfall('account')).toBe(true)
    // A catalogue gap and a different mix are the song's facts, not a warning.
    expect(isActionableShortfall('library')).toBe(false)
    expect(isActionableShortfall('mix')).toBe(false)
    expect(isActionableShortfall(null)).toBe(false)
  })

  it('has a sentence for each shortfall and none for success', () => {
    expect(shortfallNoteKey('account')).toBe('player.quality.shortfall.account')
    expect(shortfallNoteKey('library')).toBe('player.quality.shortfall.library')
    expect(shortfallNoteKey('mix')).toBe('player.quality.shortfall.mix')
    expect(shortfallNoteKey(null)).toBeNull()
  })
})

describe('tierDetail', () => {
  it('tells the paid masters apart by rate and depth, not by container', () => {
    // All three are FLAC; only the spec says which one is worth a plan upgrade.
    expect(tierDetail(tier())).toBe('FLAC · 24bit/192 kHz')
  })

  it('reports the bitrate of a lossy tier', () => {
    const mp3 = tier({ format: 'mp3', bitrateKbps: 320, sampleRateHz: 44_100, bitDepth: 16 })
    expect(tierDetail(mp3)).toBe('MP3 · 16bit/44.1 kHz · 320 kbps')
  })
})

describe('sortTiers', () => {
  it('orders best first and the cheapest plan first inside a rung', () => {
    const sorted = sortTiers([
      tier({ id: '128', quality: 'standard', membership: 'free' }),
      tier({ id: 'master', quality: 'master', membership: 'svip' }),
      tier({ id: 'flac', quality: 'lossless', membership: 'vip' }),
    ])

    expect(sorted.map(entry => entry.id)).toEqual(['master', 'flac', '128'])
  })
})
