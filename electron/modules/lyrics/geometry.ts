/**
 * Where the lyric card may sit on a display.
 *
 * The card is allowed over the macOS menu bar — the window level is raised
 * while it is on screen, which is what lets it sit there — so the region starts
 * at the top of the *display*, not the top of the work area. The Dock and the
 * taskbar stay excluded: the card floats above the desktop, but it must not
 * bury the thing the listener clicks. Every value here is a screen pixel
 * rectangle, the same units as `Screen`'s `bounds`/`workArea`.
 *
 * Kept free of Electron and Node imports so placement can be unit tested.
 */

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

/**
 * The part of a display the card may occupy.
 *
 * `bounds` is the whole screen (menu bar included) and `workArea` is what is
 * left once the menu bar and the Dock took theirs. The width and the bottom come
 * from `workArea`, so a Dock pinned to the left, right, or bottom stays clear;
 * only the top is reclaimed from `bounds`, because the menu bar is the strip the
 * card is allowed to cover. A hidden menu bar makes the two rectangles agree at
 * the top, so this is a no-op there.
 */
export function cardArea(bounds: Box, workArea: Box): Box {
  const top = Math.min(bounds.y, workArea.y)
  const bottom = Math.min(workArea.y + workArea.height, bounds.y + bounds.height)
  return {
    x: workArea.x,
    y: top,
    width: workArea.width,
    height: Math.max(1, bottom - top),
  }
}

/**
 * Puts an origin back inside {@link area}, keeping `edge` clear on the left,
 * right, and bottom.
 *
 * The top is deliberately not inset: a card the listener dragged onto the menu
 * bar is flush with the top of the screen, and margin there would leave it
 * hovering inside the bar instead. A card taller or wider than the area is
 * pinned to the area's own top-left rather than pushed off the opposite edge.
 */
export function clampOrigin(origin: Point, size: Size, area: Box, edge: number): Point {
  const left = area.x + edge
  const right = Math.max(left, area.x + area.width - size.width - edge)
  const bottom = Math.max(area.y, area.y + area.height - size.height - edge)
  return {
    x: Math.round(Math.min(Math.max(left, origin.x), right)),
    y: Math.round(Math.min(Math.max(area.y, origin.y), bottom)),
  }
}

/** How much of `box` lands inside `area`, in square pixels; 0 when they miss. */
export function overlap(box: Box, area: Box): number {
  const width = Math.min(box.x + box.width, area.x + area.width) - Math.max(box.x, area.x)
  const height = Math.min(box.y + box.height, area.y + area.height) - Math.max(box.y, area.y)
  return width > 0 && height > 0 ? width * height : 0
}

/**
 * The display holding most of `box`.
 *
 * The card may hang over the menu bar or half off a screen edge, so the origin
 * alone is not a reliable hint — a card dropped over the bar has a top-left
 * that is outside the work area it belongs to. Comparing overlap against the
 * full display bounds keeps the card on the screen it was left on.
 */
export function bestDisplay<T extends { bounds: Box }>(box: Box, displays: readonly T[]): T | null {
  let home: T | null = null
  let shared = 0
  for (const display of displays) {
    const share = overlap(box, display.bounds)
    if (share > shared) {
      shared = share
      home = display
    }
  }
  return home
}
