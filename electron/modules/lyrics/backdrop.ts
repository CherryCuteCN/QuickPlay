/**
 * The color behind the lyric line.
 *
 * The overlay is a clear window, so CSS cannot see the desktop under it, and
 * a screen capture includes the words themselves. The page therefore measures
 * the gaps around the glyphs — the leading inside the line box and the
 * padding beside it — and this module samples those rects. The ink follows
 * that backdrop, not the app's light or dark theme.
 *
 * Capturing asks macOS for screen-recording permission the first time. A
 * denied capture leaves the line on its current ink.
 */

import { desktopCapturer, screen, systemPreferences, type BrowserWindow } from 'electron'
import {
  areLyricRects,
  mapToImage,
  medianLuminance,
  readLuminances,
  type LyricRect,
} from '../../../shared/lyric-ink.js'
import { LYRICS_INK } from './contract.js'

/** Often enough that a window dragged onto a new wall updates while it moves. */
const SAMPLE_MS = 200
/** Caps the bitmap. A 5K frame every sample is pure cost; the probe is a few pixels tall. */
const MAX_EDGE = 1600

let host: BrowserWindow | null = null
let probes: LyricRect[] = []
let timer: NodeJS.Timeout | undefined
let busy = false
let again = false
/** Last luminance we sent, so a still wall does not wake the renderer. */
let sent = -1

/** Start sampling while the card is on screen. A second call keeps the timer. */
export function followBackdrop(win: BrowserWindow): void {
  host = win
  sent = -1
  if (timer !== undefined)
    return
  timer = setInterval(() => {
    requestSample(false)
  }, SAMPLE_MS)
  requestSample(true)
}

/** The card is gone. Drop the probes so a later show cannot sample a stale layout. */
export function restBackdrop(): void {
  host = null
  probes = []
  again = false
  sent = -1
  if (timer === undefined)
    return
  clearInterval(timer)
  timer = undefined
}

/** Replace the probe rects and sample now. An empty list is not a layout. */
export function offerBackdropProbes(raw: unknown): void {
  if (!areLyricRects(raw))
    return
  probes = raw.map(rect => ({ ...rect }))
  requestSample(true)
}

/** The window moved; the same probes now sit on different pixels. */
export function nudgeBackdrop(): void {
  requestSample(true)
}

function requestSample(force: boolean): void {
  if (busy) {
    again = again || force
    return
  }
  void runSample()
}

async function runSample(): Promise<void> {
  busy = true
  try {
    const luminance = await captureLuminance()
    if (luminance === null)
      return
    const quantized = Math.round(luminance * 100) / 100
    const win = host
    if (quantized === sent || !win || win.isDestroyed() || win.webContents.isDestroyed())
      return
    sent = quantized
    win.webContents.send(LYRICS_INK, { luminance: quantized })
  }
  catch {
    // Permission denied, or the display went away mid-capture. Keep the ink.
  }
  finally {
    busy = false
    if (again) {
      again = false
      requestSample(true)
    }
  }
}

async function captureLuminance(): Promise<number | null> {
  const win = host
  if (!win || win.isDestroyed() || probes.length === 0 || !screenAllowed())
    return null
  const bounds = win.getContentBounds()
  const display = screen.getDisplayMatching(bounds)
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: thumbSize(display.bounds),
  })
  const source = sources.find(item => item.display_id === String(display.id)) ?? sources[0]
  if (!source || source.thumbnail.isEmpty())
    return null
  const image = source.thumbnail
  const size = image.getSize()
  const samples: number[] = []
  for (const probe of probes) {
    const mapped = mapToImage(display.bounds, size, {
      x: bounds.x + probe.x,
      y: bounds.y + probe.y,
      width: probe.width,
      height: probe.height,
    })
    if (!mapped)
      continue
    readLuminances(image.crop(mapped).toBitmap(), samples)
  }
  return medianLuminance(samples)
}

function thumbSize(bounds: Electron.Rectangle): { width: number, height: number } {
  const long = Math.max(bounds.width, bounds.height)
  const scale = long > MAX_EDGE ? MAX_EDGE / long : 1
  return {
    width: Math.max(1, Math.round(bounds.width * scale)),
    height: Math.max(1, Math.round(bounds.height * scale)),
  }
}

function screenAllowed(): boolean {
  if (process.platform !== 'darwin')
    return true
  const status = systemPreferences.getMediaAccessStatus('screen')
  return status === 'granted' || status === 'not-determined'
}
