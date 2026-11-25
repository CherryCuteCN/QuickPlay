/**
 * What `auto` means, and why a stream fell short.
 *
 * The catalogue decides a track's ceiling far more often than the plan does:
 * most songs have no tape master, and a service that reports every one of them
 * as a downgrade trains the listener to ignore the warning that exists for the
 * case they can actually fix. These tests pin the three shortfalls apart —
 * account, library, mix — and pin `auto` as "this track's own best stereo tier".
 */

import { describe, expect, it } from 'vitest'
import {
  audioQualities,
  AUTO_QUALITY,
  autoOffer,
  compareAudioQuality,
  DEFAULT_QUALITY_REQUEST,
  planAudioQuality,
  preferredOfferQuality,
  qualityShortfall,
  reachableQualities,
} from '../../../packages/providers/src/music/quality'
import type { QualityOffer, QualityTier } from '../../../packages/providers/src/music/quality'

/** A tier row with only the fields these decisions read. */
function tier(
  quality: QualityOffer['quality'],
  options: { reachable?: boolean, available?: boolean, declaredBytes?: number | null, membership?: QualityOffer['membership'] } = {},
): QualityOffer {
  const base: QualityTier = {
    id: quality,
    quality,
    label: quality,
    bitrateKbps: null,
    format: 'flac',
    membership: options.membership ?? 'svip',
  }
  return {
    ...base,
    available: options.available ?? true,
    reachable: options.reachable ?? true,
    declaredBytes: options.declaredBytes ?? null,
  }
}

/** Best first, as a provider reports its menu. */
function menu(...offers: QualityOffer[]): QualityOffer[] {
  return offers.sort((left, right) => compareAudioQuality(right.quality, left.quality))
}

describe('the default request', () => {
  it('follows the platform rather than pinning a rung', () => {
    // A fixed `standard` default capped every listener who never opened
    // settings at 128 kbps, even on an account with a 24-bit master.
    expect(DEFAULT_QUALITY_REQUEST).toBe(AUTO_QUALITY)
    expect(AUTO_QUALITY).toBe('auto')
  })
})

describe('autoOffer', () => {
  it('takes the best playable rung', () => {
    const offers = menu(
      tier('master', { reachable: true }),
      tier('lossless', { reachable: true }),
      tier('high', { reachable: true }),
    )

    expect(autoOffer(offers)?.quality).toBe('master')
  })

  it('lands on the catalogue ceiling when the song has no master', () => {
    // The ordinary case: a track that tops out at HQ. Following the platform
    // plays it at HQ and reports no downgrade at all.
    const offers = menu(
      tier('master', { available: false, reachable: false, declaredBytes: 0 }),
      tier('hires', { available: false, reachable: false, declaredBytes: 0 }),
      tier('lossless', { available: false, reachable: false, declaredBytes: 0 }),
      tier('high', { reachable: true }),
      tier('standard', { reachable: true }),
    )

    expect(autoOffer(offers)?.quality).toBe('high')
  })

  it('skips the spatial mix', () => {
    // A spatial render is a different mix and only plays correctly through a
    // surround path, so it is never what "follow the platform" lands on.
    const offers = menu(
      tier('atmos', { reachable: true }),
      tier('hires', { reachable: true }),
      tier('standard', { reachable: true }),
    )

    expect(autoOffer(offers)?.quality).toBe('hires')
  })

  it('reports nothing playable when only the spatial mix is signed', () => {
    // Deliberate: an auto request must not silently move a listener onto
    // surround. The picker still offers it as an explicit choice.
    const offers = menu(tier('atmos', { reachable: true }))
    expect(autoOffer(offers)).toBeNull()
  })

  it('agrees with the picker preselect', () => {
    const offers = menu(
      tier('atmos', { reachable: true }),
      tier('lossless', { reachable: true }),
    )

    expect(preferredOfferQuality(offers)).toBe('lossless')
  })
})

describe('planAudioQuality', () => {
  it('walks down through stereo before it considers the spatial mix', () => {
    // Master requested on a track that only has a surround render and 320:
    // the listener must get 320 stereo, not be switched into surround.
    const plan = planAudioQuality('master', ['atmos', 'high', 'standard'])

    expect(plan.indexOf('high')).toBeLessThan(plan.indexOf('atmos'))
    expect(plan.at(-1)).toBe('atmos')
  })

  it('still starts with the requested rung', () => {
    expect(planAudioQuality('master', ['high'])[0]).toBe('master')
  })
})

describe('qualityShortfall', () => {
  it('reports nothing for an auto request', () => {
    // The catalogue's own ceiling is not a downgrade: `auto` asked for it.
    const offers = menu(tier('high', { reachable: true }))
    expect(qualityShortfall('auto', 'high', offers)).toBeNull()
  })

  it('reports nothing when the request was met', () => {
    const offers = menu(tier('lossless', { reachable: true }))
    expect(qualityShortfall('lossless', 'lossless', offers)).toBeNull()
  })

  it('blames the account when the master has the tier but refused to sign it', () => {
    // A locked row: the file exists, this plan cannot stream it. This is the
    // only shortfall a listener can fix, so it is the only one worth a warning.
    const offers = menu(
      tier('master', { available: true, reachable: false, declaredBytes: 90_000_000 }),
      tier('high', { reachable: true }),
    )

    expect(qualityShortfall('master', 'high', offers, 'free')).toBe('account')
  })

  it('blames the library when the platform reported no such file', () => {
    // A declared size of 0 is the platform saying "this master has no such
    // tier" — nothing anyone can subscribe their way out of.
    const offers = menu(
      tier('master', { available: false, reachable: false, declaredBytes: 0 }),
      tier('high', { reachable: true }),
    )

    expect(qualityShortfall('master', 'high', offers, 'svip')).toBe('library')
  })

  it('does not claim a library gap when the platform said nothing', () => {
    // Silence is not absence. With a plan that could buy the tier at all, the
    // honest answer is no claim — not "this song has no master".
    const offers = menu(
      tier('master', { available: false, reachable: false, declaredBytes: null }),
      tier('high', { reachable: true }),
    )

    expect(qualityShortfall('master', 'high', offers, 'svip')).toBeNull()
  })

  it('blames the account when the platform said nothing and the plan cannot buy it', () => {
    const offers = menu(
      tier('master', { available: false, reachable: false, declaredBytes: null, membership: 'svip' }),
      tier('high', { reachable: true, membership: 'free' }),
    )

    expect(qualityShortfall('master', 'high', offers, 'free')).toBe('account')
  })

  it('reports a different mix rather than a worse file', () => {
    const offers = menu(
      tier('atmos', { reachable: true }),
      tier('high', { reachable: true }),
    )

    expect(qualityShortfall('master', 'atmos', offers, 'svip')).toBe('mix')
  })
})

describe('reachableQualities', () => {
  it('keeps only what was signed, best first, without duplicates', () => {
    const offers = menu(
      tier('hires', { reachable: true }),
      tier('lossless', { reachable: false }),
      tier('high', { reachable: true }),
    )

    expect(reachableQualities(offers)).toEqual(['hires', 'high'])
  })

  it('never reports a rung that was not signed', () => {
    const offers = menu(tier('master', { available: true, reachable: false }))
    expect(reachableQualities(offers)).toEqual([])
  })
})

describe('the ladder itself', () => {
  it('keeps auto out of the rungs', () => {
    // `auto` is a request, not a rung: it must never sort, rank, or cycle as
    // one of the levels.
    expect(audioQualities).not.toContain(AUTO_QUALITY)
  })
})
