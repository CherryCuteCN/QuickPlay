/**
 * The per-song quality menu.
 *
 * `qualityOffers` answers two questions per tier and the tests keep them
 * separate, because conflating them is exactly what makes a quality picker lie:
 *
 * - `available` — this track's master has the tier at all (read from the size
 *   fields the song detail reports);
 * - `reachable` — the vkey probe signed a url, which is the platform saying this
 *   account may stream it right now.
 *
 * A locked row has to name the plan it needs, so every offer also carries the
 * platform's own gate for that tier.
 */

import { describe, expect, it } from 'vitest'
import { qualityOffers } from '../../../packages/providers/src/qqmusic/api/play'
import { QUALITY_ORDER, QUALITY_TIERS, type QQMusicPlayOption, type QQMusicPlayQuality } from '../../../packages/providers/src/qqmusic/types/play'
import {
  bestOffer,
  offerOf,
  preferredOfferQuality,
  reachableOffers,
  reachableQualities,
} from '../../../packages/providers/src/music/quality'

/** One probe result per tier: a url for what the account may stream. */
function options(served: readonly QQMusicPlayQuality[]): QQMusicPlayOption[] {
  return QUALITY_ORDER.map(quality => ({
    quality,
    url: served.includes(quality) ? `https://a.tc.qq.com/${quality}` : null,
    size: null,
    result: served.includes(quality) ? 0 : 104003,
  }))
}

describe('platform tiers', () => {
  it('ships every native tier best first, super-member tiers included', () => {
    expect(QUALITY_TIERS.map(tier => tier.id))
      .toEqual(['master', 'atmos', 'hires', 'flac', '320', '128', 'm4a'])
  })

  it('labels each tier the way the platform names it', () => {
    const lossless = QUALITY_TIERS.find(tier => tier.id === 'flac')
    expect(lossless?.label).toContain('SQ')
    expect(lossless?.label).toContain('无损')
  })

  it('names the plan each tier costs', () => {
    expect(QUALITY_TIERS.find(tier => tier.id === 'm4a')?.membership).toBe('free')
    expect(QUALITY_TIERS.find(tier => tier.id === '128')?.membership).toBe('free')
    expect(QUALITY_TIERS.find(tier => tier.id === '320')?.membership).toBe('vip')
    expect(QUALITY_TIERS.find(tier => tier.id === 'flac')?.membership).toBe('vip')
    // Everything above SQ is the super-member plan, which is the part a menu
    // that stopped at `flac` made invisible.
    expect(QUALITY_TIERS.find(tier => tier.id === 'hires')?.membership).toBe('svip')
    expect(QUALITY_TIERS.find(tier => tier.id === 'master')?.membership).toBe('svip')
    expect(QUALITY_TIERS.find(tier => tier.id === 'atmos')?.membership).toBe('svip')
  })
})

describe('qualityOffers', () => {
  it('marks only the tiers the platform signed', () => {
    const offers = qualityOffers(options(['320', '128']))

    expect(reachableQualities(offers)).toEqual(['high', 'standard'])
    expect(offers.find(offer => offer.id === 'flac')?.reachable).toBe(false)
  })

  it('keeps a refused tier available when the master declares a size', () => {
    // The track has an SQ master; the account just cannot stream it. That is a
    // locked row with a "needs VIP" badge, not a missing tier.
    const offers = qualityOffers(options(['128']), { flac: 30_000_000 })
    const flac = offers.find(offer => offer.id === 'flac')

    expect(flac?.available).toBe(true)
    expect(flac?.reachable).toBe(false)
    expect(flac?.membership).toBe('vip')
  })

  it('reports a tier as unavailable when the master has no size and no url', () => {
    const offers = qualityOffers(options(['128']), { flac: 0 })
    const flac = offers.find(offer => offer.id === 'flac')

    expect(flac?.available).toBe(false)
    expect(flac?.reachable).toBe(false)
  })

  it('never reports a tier as reachable without a signed url', () => {
    const offers = qualityOffers(options([]))
    expect(offers.every(offer => !offer.reachable)).toBe(true)
  })
})

describe('menu helpers', () => {
  it('picks the best reachable tier', () => {
    const offers = qualityOffers(options(['128', '320']))

    expect(bestOffer(offers)?.id).toBe('320')
    expect(preferredOfferQuality(offers)).toBe('high')
    expect(reachableOffers(offers).map(offer => offer.quality)).toEqual(['high', 'standard'])
  })

  it('finds the offer for a rung', () => {
    const offers = qualityOffers(options(['128']))
    expect(offerOf(offers, 'standard')?.id).toBe('128')
    expect(offerOf(offers, 'lossless')?.id).toBe('flac')
  })

  it('falls back to the default level when nothing is reachable', () => {
    expect(preferredOfferQuality(qualityOffers(options([])))).toBe('standard')
  })
})
