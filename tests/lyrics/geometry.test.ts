/**
 * Where the lyric card may be placed.
 *
 * The card is allowed over the macOS menu bar: the listener put it there, and
 * the window is raised high enough for the bar not to push it back. So the
 * region the placement is clamped to has to start at the top of the display
 * rather than at the top of the work area the menu bar and the Dock reserve —
 * while still handing the Dock, wherever it is pinned, its space.
 */

import { describe, expect, it } from 'vitest'
import { bestDisplay, cardArea, clampOrigin, overlap } from '../../electron/modules/lyrics/geometry'

/** A 1512x982 screen: 33px menu bar on top, 93px Dock at the bottom. */
const display = {
  bounds: { x: 0, y: 0, width: 1512, height: 982 },
  workArea: { x: 0, y: 33, width: 1512, height: 856 },
}

describe('cardArea', () => {
  it('starts at the top of the display so the card can cover the menu bar', () => {
    const area = cardArea(display.bounds, display.workArea)
    expect(area.y).toBe(0)
    expect(area.width).toBe(1512)
  })

  it('still stops short of the Dock', () => {
    const area = cardArea(display.bounds, display.workArea)
    expect(area.y + area.height).toBe(889)
  })

  it('leaves a Dock pinned to the left its space', () => {
    const area = cardArea(display.bounds, { x: 80, y: 33, width: 1432, height: 949 })
    expect(area.x).toBe(80)
    expect(area.width).toBe(1432)
    expect(area.y).toBe(0)
  })

  it('follows a display whose origin is off the primary screen', () => {
    const left = {
      bounds: { x: -1920, y: -120, width: 1920, height: 1080 },
      workArea: { x: -1920, y: -95, width: 1920, height: 1000 },
    }
    // Top from the display (-120), bottom from the work area (-95 + 1000).
    expect(cardArea(left.bounds, left.workArea)).toEqual({
      x: -1920,
      y: -120,
      width: 1920,
      height: 1025,
    })
  })

  it('is a no-op when the menu bar is hidden', () => {
    const hidden = { bounds: display.bounds, workArea: { x: 0, y: 0, width: 1512, height: 889 } }
    expect(cardArea(hidden.bounds, hidden.workArea)).toEqual({ x: 0, y: 0, width: 1512, height: 889 })
  })
})

describe('clampOrigin', () => {
  const area = cardArea(display.bounds, display.workArea)
  const size = { width: 720, height: 165 }

  it('lets a card sit flush with the top of the display', () => {
    expect(clampOrigin({ x: 400, y: 0 }, size, area, 16)).toEqual({ x: 400, y: 0 })
  })

  it('lets a card be dragged past the top edge without leaving the screen', () => {
    // A drag can report a few pixels above the display while the finger is still
    // moving; pinning the card to the top row is the useful result.
    expect(clampOrigin({ x: 400, y: -140 }, size, area, 16).y).toBe(0)
  })

  it('keeps the card clear of the side and bottom edges', () => {
    const origin = clampOrigin({ x: 5000, y: 5000 }, size, area, 16)
    expect(origin.x).toBe(1512 - 720 - 16)
    expect(origin.y).toBe(889 - 165 - 16)
  })

  it('pins a card wider than the screen to the left edge', () => {
    expect(clampOrigin({ x: 300, y: 100 }, { width: 2000, height: 165 }, area, 16).x).toBe(16)
  })

  it('pins a card taller than the screen to the top edge', () => {
    expect(clampOrigin({ x: 300, y: 400 }, { width: 720, height: 2000 }, area, 16).y).toBe(0)
  })
})

describe('overlap', () => {
  it('measures the shared pixels of two boxes', () => {
    expect(overlap({ x: 0, y: 0, width: 100, height: 100 }, { x: 50, y: 50, width: 100, height: 100 })).toBe(2500)
  })

  it('is zero for boxes that only touch an edge', () => {
    expect(overlap({ x: 0, y: 0, width: 100, height: 100 }, { x: 100, y: 0, width: 100, height: 100 })).toBe(0)
  })
})

describe('bestDisplay', () => {
  const primary = { bounds: { x: 0, y: 0, width: 1512, height: 982 } }
  const external = { bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }

  it('picks the display holding most of the card', () => {
    const card = { x: 1400, y: 300, width: 720, height: 165 }
    expect(bestDisplay(card, [primary, external])).toBe(external)
  })

  it('keeps a card parked over the menu bar on its own display', () => {
    // The top row is outside every work area, but it is inside these bounds.
    const card = { x: 200, y: 0, width: 720, height: 165 }
    expect(bestDisplay(card, [primary, external])).toBe(primary)
  })

  it('returns null when the card is off every display', () => {
    const card = { x: 9000, y: 9000, width: 720, height: 165 }
    expect(bestDisplay(card, [primary, external])).toBeNull()
  })
})
