import { describe, expect, it } from 'vitest'
import { contentShift, glyphExitOpacity, PAN_ANCHOR, stepSpring } from '../../app/utils/lyrics-motion'

describe('lyric pan', () => {
  it('eases into both edges and centres a row that fits', () => {
    const view = 200
    const start = view * PAN_ANCHOR
    expect(contentShift(160, view, start)).toBe(20)
    expect(contentShift(300, view, start)).toBe(0)
    expect(contentShift(300, view, start + 1)).toBeGreaterThan(-1)
    expect(contentShift(300, view, start + 50)).toBe(-50)
    expect(contentShift(300, view, start + 99)).toBeLessThan(-99)
    expect(contentShift(300, view, start + 100)).toBe(-100)
  })

  it('takes the same path toward a fixed target when a frame is dropped', () => {
    const regular = { x: 0, v: 0 }
    const dropped = { x: 0, v: 0 }
    for (let frame = 0; frame < 3; frame += 1)
      stepSpring(regular, -100, 1 / 60)
    stepSpring(dropped, -100, 3 / 60)
    expect(dropped.x).toBeCloseTo(regular.x)
    expect(dropped.v).toBeCloseTo(regular.v)
  })
})

describe('lyric exit fade', () => {
  it('keeps unpanned text solid and fades glyphs in left-to-right order', () => {
    const first = { left: 0, width: 10 }
    const next = { left: 10, width: 10 }
    expect(glyphExitOpacity(first, 20)).toBe(1)
    expect(glyphExitOpacity(next, -5)).toBe(1)
    expect(glyphExitOpacity(first, -2)).toBeGreaterThan(glyphExitOpacity(first, -5))
    expect(glyphExitOpacity(first, -5)).toBeGreaterThan(0)
    expect(glyphExitOpacity(first, -10)).toBe(0)
    expect(glyphExitOpacity(next, -10)).toBeGreaterThan(0)
    expect(glyphExitOpacity(first, 0)).toBe(1)
  })

  it('fades narrow and wide glyphs according to their own widths', () => {
    const letter = { left: 40, width: 8 }
    const character = { left: 40, width: 24 }
    expect(glyphExitOpacity(letter, -44)).toBeGreaterThan(0)
    expect(glyphExitOpacity(letter, -48)).toBe(0)
    expect(glyphExitOpacity(character, -48)).toBeGreaterThan(0)
    expect(glyphExitOpacity(character, -52)).toBe(glyphExitOpacity(letter, -44))
    expect(glyphExitOpacity(character, -64)).toBe(0)
  })
})
