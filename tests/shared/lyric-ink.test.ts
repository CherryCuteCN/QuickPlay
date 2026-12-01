/**
 * Contrast for the floating lyric.
 *
 * The overlay picks ink from the pixels behind the line. The decision has to
 * ignore a few glyph pixels that leaked into the probe, and it has to stay
 * put while a photo hovers around the middle of the range.
 */

import { describe, expect, it } from 'vitest'
import {
  areLyricRects,
  isLyricInk,
  lyricTone,
  mapToImage,
  medianLuminance,
  parseCssRgb,
  readLuminances,
  relativeLuminance,
} from '../../shared/lyric-ink'

describe('relativeLuminance', () => {
  it('treats white as 1 and black as 0', () => {
    expect(relativeLuminance(255, 255, 255)).toBe(1)
    expect(relativeLuminance(0, 0, 0)).toBe(0)
  })

  it('weights green above red, and red above blue', () => {
    const red = relativeLuminance(255, 0, 0)
    const green = relativeLuminance(0, 255, 0)
    const blue = relativeLuminance(0, 0, 255)
    expect(green).toBeGreaterThan(red)
    expect(red).toBeGreaterThan(blue)
  })
})

describe('lyricTone', () => {
  it('uses dark ink on a light backdrop and light ink on a dark one', () => {
    expect(lyricTone(0.9, 'light')).toBe('dark')
    expect(lyricTone(0.1, 'dark')).toBe('light')
  })

  it('keeps the current ink while the backdrop sits in the middle', () => {
    expect(lyricTone(0.5, 'light')).toBe('light')
    expect(lyricTone(0.5, 'dark')).toBe('dark')
  })

  it('ignores a non-finite sample', () => {
    expect(lyricTone(Number.NaN, 'dark')).toBe('dark')
  })
})

describe('medianLuminance', () => {
  it('ignores a minority of pixels that are the glyph, not the wall', () => {
    const pixels = new Uint8Array([
      0, 0, 0, 255,
      0, 0, 0, 255,
      0, 0, 0, 255,
      255, 255, 255, 255,
    ])
    const samples: number[] = []
    readLuminances(pixels, samples)
    expect(medianLuminance(samples)).toBe(0)
  })

  it('averages the two middle values of an even sample', () => {
    expect(medianLuminance([0, 1])).toBe(0.5)
  })

  it('returns null when nothing was sampled', () => {
    expect(medianLuminance([])).toBeNull()
  })
})

describe('mapToImage', () => {
  const display = { x: 100, y: 50, width: 1000, height: 800 }

  it('scales a probe into the thumbnail', () => {
    expect(mapToImage(display, { width: 500, height: 400 }, { x: 200, y: 150, width: 40, height: 20 })).toEqual({
      x: 50,
      y: 50,
      width: 20,
      height: 10,
    })
  })

  it('clips a probe that crosses the display edge', () => {
    expect(mapToImage(display, { width: 100, height: 80 }, { x: 90, y: 40, width: 30, height: 20 })).toEqual({
      x: 0,
      y: 0,
      width: 2,
      height: 1,
    })
  })

  it('returns null when the probe misses the display', () => {
    expect(mapToImage(display, { width: 100, height: 80 }, { x: 0, y: 0, width: 10, height: 10 })).toBeNull()
  })
})

describe('areLyricRects', () => {
  it('accepts a probe the overlay measured', () => {
    expect(areLyricRects([{ x: 12, y: 40, width: 18, height: 4 }])).toBe(true)
  })

  it('rejects an empty list, a bad span, and a flood', () => {
    expect(areLyricRects([])).toBe(false)
    expect(areLyricRects([{ x: 0, y: 0, width: 0, height: 4 }])).toBe(false)
    expect(areLyricRects(Array.from({ length: 9 }, () => ({ x: 0, y: 0, width: 4, height: 4 })))).toBe(false)
  })
})

describe('isLyricInk', () => {
  it('accepts a luminance and rejects one outside 0..1', () => {
    expect(isLyricInk({ luminance: 0.42 })).toBe(true)
    expect(isLyricInk({ luminance: 1.2 })).toBe(false)
    expect(isLyricInk(null)).toBe(false)
  })
})

describe('parseCssRgb', () => {
  it('reads the colors the card actually paints', () => {
    expect(parseCssRgb('rgb(252, 252, 253)')).toEqual({ r: 252, g: 252, b: 253, alpha: 1 })
    expect(parseCssRgb('rgba(30, 32, 39, 1)')).toEqual({ r: 30, g: 32, b: 39, alpha: 1 })
    expect(parseCssRgb('rgb(244 244 246 / 36%)')).toEqual({ r: 244, g: 244, b: 246, alpha: 0.36 })
  })

  it('rejects a color it cannot sample', () => {
    expect(parseCssRgb('transparent')).toBeNull()
  })
})
