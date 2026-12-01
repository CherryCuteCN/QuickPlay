import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import {
  clampLyricFont,
  LYRIC_FACE_NAME_LIMIT,
  LYRIC_FONT_DEFAULT,
  LYRIC_FONT_FAMILY_DEFAULT,
  sanitizeLyricFontFamily,
} from '../../../shared/lyrics.js'

/**
 * Where the listener left the overlay.
 *
 * The window is hidden rather than destroyed, but a quit still forgets an
 * unsaved origin — and the lock has to survive, because a click-through window
 * that comes back unlocked is a window the listener has to lock again. The type
 * size and face survive for the same reason: they are chosen once and meant to
 * stick, not something to re-pick on every launch.
 */
export interface LyricPlacement {
  /** Left edge in screen pixels, or null until the listener has moved it. */
  x: number | null
  /** Top edge in screen pixels, or null until the listener has moved it. */
  y: number | null
  fontSize: number
  fontFamily: string
  /** Display name of the adopted font file, or empty. The file itself is on disk. */
  faceFile: string
  locked: boolean
}

function placementPath(): string {
  return join(app.getPath('userData'), 'lyrics.json')
}

function fallback(): LyricPlacement {
  return {
    x: null,
    y: null,
    fontSize: LYRIC_FONT_DEFAULT,
    fontFamily: LYRIC_FONT_FAMILY_DEFAULT,
    faceFile: '',
    locked: false,
  }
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
      fontFamily: sanitizeLyricFontFamily(body.fontFamily),
      faceFile: sanitizeFaceName(body.faceFile),
      locked: body.locked === true,
    }
  }
  catch {
    return fallback()
  }
}

/**
 * The stored font's display name.
 *
 * Only ever shown, never resolved to a path — the file is found by extension in the
 * app's own directory — so anything path-shaped is dropped rather than sanitized.
 */
function sanitizeFaceName(value: unknown): string {
  if (typeof value !== 'string')
    return ''
  const name = value.replace(/[/\\]/g, '').trim().slice(0, LYRIC_FACE_NAME_LIMIT)
  return name
}

export function writeLyricPlacement(placement: LyricPlacement): void {
  try {
    writeFileSync(placementPath(), JSON.stringify(placement))
  }
  catch {
    // The in-memory placement still applies for this session.
  }
}
