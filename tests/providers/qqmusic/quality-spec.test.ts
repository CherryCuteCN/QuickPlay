/**
 * The vkey tier map.
 *
 * Filename prefix and extension are what the endpoint keys its response on, so
 * a wrong mapping silently returns another tier's url — a lossless file served
 * for a "standard" request. These are pinned here because nothing else in the
 * provider can catch that.
 */

import { describe, expect, it } from 'vitest'
import {
  QUALITY_OF,
  QUALITY_ORDER,
  QUALITY_SPEC,
  type QQMusicPlayQuality,
} from '../../../packages/providers/src/qqmusic/types/play'
import { normalizeAudioQuality } from '../../../packages/providers/src/music/quality'

const NATIVE: QQMusicPlayQuality[] = ['m4a', '128', '320', 'flac', 'hires', 'master', 'atmos']

describe('QUALITY_SPEC', () => {
  it('covers every native tier exactly once', () => {
    expect(Object.keys(QUALITY_SPEC).sort()).toEqual([...NATIVE].sort())
  })

  it('maps each tier onto a distinct shared rung', () => {
    const rungs = NATIVE.map(tier => QUALITY_SPEC[tier].quality)
    expect(new Set(rungs).size).toBe(NATIVE.length)
  })

  it('uses the documented filename prefixes', () => {
    expect(QUALITY_SPEC.m4a.prefix).toBe('C400')
    expect(QUALITY_SPEC['128'].prefix).toBe('M500')
    expect(QUALITY_SPEC['320'].prefix).toBe('M800')
    expect(QUALITY_SPEC.flac.prefix).toBe('F000')
    // The super-member tiers ride their own prefixes; a wrong one silently
    // returns another tier's file.
    expect(QUALITY_SPEC.hires.prefix).toBe('RS01')
    expect(QUALITY_SPEC.master.prefix).toBe('AI00')
    expect(QUALITY_SPEC.atmos.prefix).toBe('Q000')
  })

  it('pairs each prefix with its real container', () => {
    expect(QUALITY_SPEC.m4a.ext).toBe('.m4a')
    expect(QUALITY_SPEC['128'].ext).toBe('.mp3')
    expect(QUALITY_SPEC['320'].ext).toBe('.mp3')
    expect(QUALITY_SPEC.flac.ext).toBe('.flac')
    expect(QUALITY_SPEC.hires.ext).toBe('.flac')
    expect(QUALITY_SPEC.master.ext).toBe('.flac')
    expect(QUALITY_SPEC.atmos.ext).toBe('.flac')
  })

  it('reads the master and spatial sizes out of the modern array', () => {
    expect(QUALITY_SPEC.master.sizeKey).toBe('size_new[0]')
    expect(QUALITY_SPEC.atmos.sizeKey).toBe('size_new[1]')
    expect(QUALITY_SPEC.hires.sizeKey).toBe('size_hires')
  })

  it('gates the top of the ladder behind the super-member plan', () => {
    expect(QUALITY_SPEC.hires.membership).toBe('svip')
    expect(QUALITY_SPEC.master.membership).toBe('svip')
    expect(QUALITY_SPEC.atmos.membership).toBe('svip')
  })

  it('reports the nominal bitrate of each lossy tier', () => {
    expect(QUALITY_SPEC.m4a.bitrateKbps).toBe(96)
    expect(QUALITY_SPEC['128'].bitrateKbps).toBe(128)
    expect(QUALITY_SPEC['320'].bitrateKbps).toBe(320)
  })

  it('reports lossless as an unknown bitrate', () => {
    // The real number depends on the master; guessing it would be a lie.
    expect(QUALITY_SPEC.flac.bitrateKbps).toBeNull()
  })

  it('agrees with the shared ladder for every tier', () => {
    for (const tier of NATIVE)
      expect(QUALITY_SPEC[tier].quality).toBe(normalizeAudioQuality(tier))
  })
})

describe('QUALITY_OF', () => {
  it('maps each rung onto exactly one native tier', () => {
    const rungs = ['low', 'standard', 'high', 'lossless', 'hires', 'atmos', 'master'] as const
    expect(Object.keys(QUALITY_OF).sort()).toEqual([...rungs].sort())
    expect(new Set(Object.values(QUALITY_OF)).size).toBe(rungs.length)
  })

  it('inverts QUALITY_SPEC back onto the same tier', () => {
    for (const tier of NATIVE)
      expect(QUALITY_OF[QUALITY_SPEC[tier].quality]).toBe(tier)
  })
})

describe('QUALITY_ORDER', () => {
  it('probes best first', () => {
    expect(QUALITY_ORDER).toEqual(['master', 'atmos', 'hires', 'flac', '320', '128', 'm4a'])
  })

  it('lists every native tier', () => {
    expect([...QUALITY_ORDER].sort()).toEqual([...NATIVE].sort())
  })
})
