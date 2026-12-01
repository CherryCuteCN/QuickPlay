import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { clampLyricFont, LYRIC_FONT_DEFAULT } from '../../../shared/lyrics.js'

/**
 * Where the listener left the overlay.
 *
 * The window is hidden rather than destroyed, but a quit still forgets an
 * unsaved origin — and the lock has to survive, because a click-through window
 * that comes back unlocked is a window the listener has to lock again.
 */
export interface LyricPlacement {
  /** Left edge in screen pixels, or null until the listener has moved it. */
  x: number | null
  /** Top edge in screen pixels, or null until the listener has moved it. */
  y: number | null
  fontSize: number
  locked: boolean
}

function placementPath(): string {
  return join(app.getPath('userData'), 'lyrics.json')
}

function fallback(): LyricPlacement {
  return { x: null, y: null, fontSize: LYRIC_FONT_DEFAULT, locked: false }
}

function coordinate(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function readLyricPlacement(): LyricPlacement {
  try {
    const raw: unknown = JSON.parse(readFileSync(placementPath(), 'utf8'))
    if (!raw || typeof raw !== 'object')
      return fallback()
    const body = raw as Record<string, unknown>
    return {
      x: coordinate(body.x),
      y: coordinate(body.y),
      fontSize: clampLyricFont(typeof body.fontSize === 'number' ? body.fontSize : LYRIC_FONT_DEFAULT),
      locked: body.locked === true,
    }
  }
  catch {
    return fallback()
  }
}

export function writeLyricPlacement(placement: LyricPlacement): void {
  try {
    writeFileSync(placementPath(), JSON.stringify(placement))
  }
  catch {
    // The in-memory placement still applies for this session.
  }
}
