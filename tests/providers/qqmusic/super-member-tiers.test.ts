/**
 * The super-member tiers on QQ.
 *
 * The plan ladder means nothing if the top of it cannot be seen: a Hi-Res
 * master, a tape master and a spatial mix are three separate rungs, and a menu
 * that stops at SQ lossless makes a super-member plan look like it buys nothing.
 *
 * These tests pin the two halves that make them visible — the declared size
 * fields (`size_hires`, and the indexed `size_new[...]` array) and the plan each
 * tier costs — plus the honest distinction between "this master has no such
 * file" and "your plan cannot stream it".
 */

import { describe, expect, it } from 'vitest'
import { declaredSize, QUALITY_TIERS } from '../../../packages/providers/src/qqmusic/types/play'
import { qualityOffers } from '../../../packages/providers/src/qqmusic/api/play'
import type { QQMusicPlayOption } from '../../../packages/providers/src/qqmusic/types/play'
import { normalizeSong } from '../../../packages/providers/src/qqmusic/api/normalize'
import { audioQualities, audioQualityInfo } from '../../../packages/providers/src/music/quality'

describe('declaredSize', () => {
  it('reads a plain size field', () => {
    expect(declaredSize({ size_hires: 12_345 }, 'size_hires')).toBe(12_345)
    expect(declaredSize({ size_hires: '12345' }, 'size_hires')).toBe(12_345)
  })

  it('reads one slot of the modern-quality array', () => {
    // size_new[0] is the tape master, size_new[1] the stereo spatial mix.
    const file = { size_new: [0, 4_000, 2_000] }
    expect(declaredSize(file, 'size_new[0]')).toBe(0)
    expect(declaredSize(file, 'size_new[1]')).toBe(4_000)
    expect(declaredSize(file, 'size_new[2]')).toBe(2_000)
  })

  it('treats a slot past the end as a declared miss, not an unknown', () => {
    // The platform reported the array and simply has nothing there, which is a
    // real "no such file", unlike a field that was never sent.
    expect(declaredSize({ size_new: [1_000_000] }, 'size_new[3]')).toBe(0)
  })

  it('reports null when the payload says nothing at all', () => {
    expect(declaredSize({}, 'size_hires')).toBeNull()
    expect(declaredSize({ size_new: 'nonsense' }, 'size_new[0]')).toBeNull()
  })
})

describe('normalizeSong sizes', () => {
  it('picks up the super-member tiers from the file table', () => {
    const song = normalizeSong({
      mid: 'song1',
      name: 'Track',
      file: {
        media_mid: 'media1',
        size_128mp3: 4_000_000,
        size_flac: 30_000_000,
        size_hires: 60_000_000,
        size_new: [90_000_000, 50_000_000],
      },
    })

    expect(song?.sizes.hires).toBe(60_000_000)
    expect(song?.sizes.master).toBe(90_000_000)
    expect(song?.sizes.atmos).toBe(50_000_000)
  })
})

describe('the plan each rung costs', () => {
  it('gates everything above SQ behind the super-member plan', () => {
    const plan = Object.fromEntries(QUALITY_TIERS.map(tier => [tier.quality, tier.membership]))
    expect(plan.low).toBe('free')
    expect(plan.standard).toBe('free')
    expect(plan.high).toBe('vip')
    expect(plan.lossless).toBe('vip')
    expect(plan.hires).toBe('svip')
    expect(plan.atmos).toBe('svip')
    expect(plan.master).toBe('svip')
  })

  it('ranks the tape master above the spatial mix and hi-res', () => {
    expect(audioQualityInfo.master.rank).toBeGreaterThan(audioQualityInfo.hires.rank)
    expect(audioQualityInfo.master.rank).toBeGreaterThan(audioQualityInfo.atmos.rank)
    expect(audioQualities.at(-1)).toBe('master')
  })

  it('tells the paid FLACs apart by their spec, not their container', () => {
    const lossless = QUALITY_TIERS.find(tier => tier.quality === 'lossless')
    const hires = QUALITY_TIERS.find(tier => tier.quality === 'hires')
    const master = QUALITY_TIERS.find(tier => tier.quality === 'master')

    // All three are FLAC; only the bit depth and rate say which one is worth a
    // plan upgrade.
    expect([lossless?.format, hires?.format, master?.format]).toEqual(['flac', 'flac', 'flac'])
    expect(lossless?.bitDepth).toBe(16)
    expect(hires?.bitDepth).toBe(24)
    expect(master?.sampleRateHz).toBe(192_000)
  })
})

describe('qualityOffers with a full file table', () => {
  const options: QQMusicPlayOption[] = [
    { quality: 'm4a', url: 'https://a.test/x.m4a', size: null, result: 0 },
    { quality: '128', url: 'https://a.test/x.mp3', size: null, result: 0 },
    { quality: '320', url: 'https://a.test/x.mp3', size: null, result: 0 },
    { quality: 'flac', url: 'https://a.test/x.flac', size: null, result: 0 },
    // The account is refused the three paid masters, exactly as a green-diamond
    // (non-super) plan behaves.
    { quality: 'hires', url: null, size: null, result: 104003 },
    { quality: 'master', url: null, size: null, result: 104003 },
    { quality: 'atmos', url: null, size: null, result: 104003 },
  ]

  it('keeps refused paid tiers visible as locked rows', () => {
    const offers = qualityOffers(options, { flac: 30_000_000, hires: 60_000_000, master: 90_000_000, atmos: 50_000_000 })

    for (const id of ['hires', 'master', 'atmos']) {
      const offer = offers.find(entry => entry.id === id)
      expect(offer?.available).toBe(true)
      expect(offer?.reachable).toBe(false)
      expect(offer?.membership).toBe('svip')
    }
  })

  it('hides a tier the master genuinely lacks', () => {
    // No size and no signed url: this track has no tape master at all, which is
    // a different row from "locked".
    const offers = qualityOffers(options, { flac: 30_000_000, hires: 60_000_000 })

    expect(offers.find(entry => entry.id === 'master')?.available).toBe(false)
    expect(offers.find(entry => entry.id === 'atmos')?.available).toBe(false)
  })

  it('marks a signed tier reachable even when the table omits its size', () => {
    const offers = qualityOffers(options)
    const flac = offers.find(entry => entry.id === 'flac')

    expect(flac?.available).toBe(true)
    expect(flac?.reachable).toBe(true)
  })
})
