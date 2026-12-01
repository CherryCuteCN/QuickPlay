// Shared by the lyrics overlay and the Electron main process.
// No DOM, Node, or Electron imports: both typechecks have to accept it.

/** Light ink for a dark backdrop, dark ink for a light one. */
export type LyricTone = 'light' | 'dark'

/** A rectangle in CSS pixels, either inside the overlay or on the screen. */
export interface LyricRect {
  x: number
  y: number
  width: number
  height: number
}

/** The backdrop sample the overlay turns into an ink tone. */
export interface LyricInk {
  /** Relative luminance of the pixels behind the line, 0..1. */
  luminance: number
}

export interface CssRgb {
  r: number
  g: number
  b: number
  alpha: number
}

/** How many probe rects one message may carry. More than this is not a layout. */
const MAX_PROBES = 8

const RGB = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+)(%?))?\s*\)$/

/**
 * sRGB relative luminance, 0 for black and 1 for white.
 *
 * Channels are 0..255. This is the weight a contrast decision has to use:
 * a plain average treats green and blue as equal, and a bright green wall
 * would then pick white text that disappears into it.
 */
export function relativeLuminance(red: number, green: number, blue: number): number {
  const channel = (value: number): number => {
    const s = Math.min(1, Math.max(0, value / 255))
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)
}

/**
 * Keep the current ink across the middle of the range.
 *
 * A photograph behind the line crosses 0.5 on almost every sample. Flipping
 * there makes the words strobe. The ink only changes once the backdrop has
 * clearly gone light or clearly gone dark.
 */
export function lyricTone(luminance: number, previous: LyricTone): LyricTone {
  if (!Number.isFinite(luminance))
    return previous
  const value = Math.min(1, Math.max(0, luminance))
  if (previous === 'dark')
    return value < 0.42 ? 'light' : 'dark'
  return value > 0.58 ? 'dark' : 'light'
}

/** Append one BGRA pixel's luminance per pixel. `toBitmap` is BGRA. */
export function readLuminances(bgra: Uint8Array, out: number[]): void {
  for (let i = 0; i + 3 < bgra.length; i += 4)
    out.push(relativeLuminance(bgra[i + 2] ?? 0, bgra[i + 1] ?? 0, bgra[i] ?? 0))
}

/** Median, so a few glyph pixels that leaked into the probe cannot swing it. */
export function medianLuminance(values: readonly number[]): number | null {
  if (values.length === 0)
    return null
  const sorted = values.slice().sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const upper = sorted[mid] ?? 0
  if (sorted.length % 2 === 1)
    return upper
  return ((sorted[mid - 1] ?? 0) + upper) / 2
}

/**
 * Map a screen-space rect into a thumbnail that covers `display`.
 *
 * The thumbnail is the whole display scaled to `image`, so a probe has to be
 * scaled by the same ratio and clipped to the bitmap. No overlap is a probe
 * that slid onto the next monitor.
 */
export function mapToImage(
  display: LyricRect,
  image: { width: number, height: number },
  rect: LyricRect,
): LyricRect | null {
  if (display.width <= 0 || display.height <= 0 || image.width <= 0 || image.height <= 0)
    return null
  const sx = image.width / display.width
  const sy = image.height / display.height
  const left = Math.floor((rect.x - display.x) * sx)
  const top = Math.floor((rect.y - display.y) * sy)
  const right = Math.ceil((rect.x + rect.width - display.x) * sx)
  const bottom = Math.ceil((rect.y + rect.height - display.y) * sy)
  const x = Math.max(0, left)
  const y = Math.max(0, top)
  const x2 = Math.min(image.width, right)
  const y2 = Math.min(image.height, bottom)
  if (x2 - x < 1 || y2 - y < 1)
    return null
  return { x, y, width: x2 - x, height: y2 - y }
}

export function isLyricInk(value: unknown): value is LyricInk {
  if (!value || typeof value !== 'object')
    return false
  const luminance = (value as { luminance?: unknown }).luminance
  return typeof luminance === 'number' && Number.isFinite(luminance) && luminance >= 0 && luminance <= 1
}

export function areLyricRects(value: unknown): value is LyricRect[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PROBES)
    return false
  return value.every(isLyricRect)
}

function isLyricRect(value: unknown): value is LyricRect {
  if (!value || typeof value !== 'object')
    return false
  const body = value as Record<string, unknown>
  return finiteSpan(body.x) && finiteSpan(body.y) && positiveSpan(body.width) && positiveSpan(body.height)
}

function finiteSpan(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 100_000
}

function positiveSpan(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 8_000
}

/** `getComputedStyle` colors, commas or the newer space syntax. */
export function parseCssRgb(value: string): CssRgb | null {
  const match = RGB.exec(value.trim())
  if (!match)
    return null
  const r = Number(match[1])
  const g = Number(match[2])
  const b = Number(match[3])
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b))
    return null
  let alpha = 1
  if (match[4] !== undefined) {
    const raw = Number(match[4])
    if (!Number.isFinite(raw))
      return null
    alpha = match[5] === '%' ? raw / 100 : raw
  }
  return { r, g, b, alpha }
}
