/**
 * Shared quality ladder.
 *
 * Every provider speaks these four rungs, so the alias table and the downgrade
 * planner are the contract the rest of the app depends on. Unknown words must
 * be rejected rather than guessed — a typo in a settings file should fall back
 * to the caller's default, not silently downgrade a stream.
 */

import { describe, expect, it } from 'vitest'
import {
  audioQualities,
  bestAudioQuality,
  compareAudioQuality,
  DEFAULT_AUDIO_QUALITY,
  isAudioQuality,
  normalizeAudioQuality,
  planAudioQuality,
  qualityFromBitrate,
  qualityRank,
} from '../../../packages/providers/src/music/quality'

describe('normalizeAudioQuality', () => {
  it('accepts canonical levels', () => {
    for (const level of audioQualities)
      expect(normalizeAudioQuality(level)).toBe(level)
  })

  it('maps QQ native tier codes', () => {
    expect(normalizeAudioQuality('m4a')).toBe('low')
    expect(normalizeAudioQuality('128')).toBe('standard')
    expect(normalizeAudioQuality('320')).toBe('high')
    expect(normalizeAudioQuality('flac')).toBe('lossless')
  })

  it('maps NetEase tier names', () => {
    expect(normalizeAudioQuality('exhigh')).toBe('high')
    expect(normalizeAudioQuality('higher')).toBe('high')
    // NetEase's master tier is a master, not merely CD-quality lossless.
    expect(normalizeAudioQuality('jymaster')).toBe('master')
    expect(normalizeAudioQuality('sky')).toBe('atmos')
  })

  it('keeps the paid masters on their own rungs', () => {
    // Collapsing these onto `lossless` is what hid every super-member tier.
    expect(normalizeAudioQuality('hires')).toBe('hires')
    expect(normalizeAudioQuality('rs01')).toBe('hires')
    expect(normalizeAudioQuality('ai00')).toBe('master')
    expect(normalizeAudioQuality('臻品母带')).toBe('master')
    expect(normalizeAudioQuality('q000')).toBe('atmos')
    expect(normalizeAudioQuality('臻品全景声')).toBe('atmos')
    expect(normalizeAudioQuality('dsd')).toBe('master')
  })

  it('is insensitive to case, spaces, dashes and underscores', () => {
    expect(normalizeAudioQuality('Very High')).toBe('high')
    expect(normalizeAudioQuality('very_high')).toBe('high')
    expect(normalizeAudioQuality('very-high')).toBe('high')
    expect(normalizeAudioQuality('  FLAC  ')).toBe('lossless')
  })

  it('accepts locale labels', () => {
    expect(normalizeAudioQuality('无损')).toBe('lossless')
    expect(normalizeAudioQuality('流畅')).toBe('low')
    expect(normalizeAudioQuality('高品质')).toBe('high')
  })

  it('reads bare bitrates and their spellings', () => {
    expect(normalizeAudioQuality(96)).toBe('low')
    expect(normalizeAudioQuality(128)).toBe('standard')
    expect(normalizeAudioQuality(320)).toBe('high')
    expect(normalizeAudioQuality('320kbps')).toBe('high')
    expect(normalizeAudioQuality('500kbps')).toBe('lossless')
  })

  it('rejects anything unknown instead of guessing', () => {
    expect(normalizeAudioQuality('ultra')).toBeNull()
    expect(normalizeAudioQuality('')).toBeNull()
    expect(normalizeAudioQuality('   ')).toBeNull()
    expect(normalizeAudioQuality(null)).toBeNull()
    expect(normalizeAudioQuality(undefined)).toBeNull()
    expect(normalizeAudioQuality({})).toBeNull()
  })
})

describe('qualityFromBitrate', () => {
  it('buckets by the nominal ladder', () => {
    expect(qualityFromBitrate(96)).toBe('low')
    expect(qualityFromBitrate(112)).toBe('low')
    expect(qualityFromBitrate(128)).toBe('standard')
    expect(qualityFromBitrate(192)).toBe('standard')
    expect(qualityFromBitrate(320)).toBe('high')
    expect(qualityFromBitrate(400)).toBe('high')
    expect(qualityFromBitrate(1411)).toBe('lossless')
  })

  it('rejects nonsense', () => {
    expect(qualityFromBitrate(0)).toBeNull()
    expect(qualityFromBitrate(-1)).toBeNull()
    expect(qualityFromBitrate(Number.NaN)).toBeNull()
  })
})

describe('isAudioQuality', () => {
  it('only accepts the canonical four', () => {
    expect(isAudioQuality('high')).toBe(true)
    expect(isAudioQuality('320')).toBe(false)
    expect(isAudioQuality(320)).toBe(false)
  })
})

describe('ranking helpers', () => {
  it('orders worst to best', () => {
    expect(qualityRank('low')).toBeLessThan(qualityRank('lossless'))
    expect(compareAudioQuality('high', 'standard')).toBeGreaterThan(0)
  })

  it('picks the best of a list', () => {
    expect(bestAudioQuality(['low', 'high', 'standard'])).toBe('high')
    expect(bestAudioQuality([])).toBeNull()
  })
})

describe('planAudioQuality', () => {
  it('tries the requested rung first', () => {
    const plan = planAudioQuality('high', ['lossless', 'high', 'standard'])
    expect(plan[0]).toBe('high')
  })

  it('degrades down before climbing up', () => {
    // Free account asking for lossless: high, standard, then low.
    expect(planAudioQuality('lossless', ['high', 'standard', 'low']))
      .toEqual(['lossless', 'high', 'standard', 'low'])
  })

  it('climbs from a rung the track does not have', () => {
    // A master that only exists at 320 must still return audio for a low request.
    expect(planAudioQuality('low', ['high'])).toEqual(['low', 'high'])
  })

  it('never repeats a rung', () => {
    const plan = planAudioQuality('standard', ['low', 'standard', 'high'])
    expect(new Set(plan).size).toBe(plan.length)
  })

  it('always starts with the requested rung even when unsupported', () => {
    expect(planAudioQuality('lossless', ['low'])[0]).toBe('lossless')
  })
})

describe('DEFAULT_AUDIO_QUALITY', () => {
  it('is a stable, sane default', () => {
    expect(DEFAULT_AUDIO_QUALITY).toBe('standard')
  })
})
