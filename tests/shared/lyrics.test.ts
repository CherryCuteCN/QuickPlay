/**
 * The clock guard for the lyrics overlay.
 *
 * The overlay paints whatever the capsule sends over IPC, so a malformed sample
 * has to be dropped before it can seek the line, and a valid one has to survive
 * untouched — including a paused song and a duration the player does not know yet.
 */

import { describe, expect, it } from 'vitest'
import {
  APP_FACE_VARIABLE,
  clampLyricFont,
  isLyricClock,
  isLyricWindowState,
  LYRIC_FACE_FAMILY,
  LYRIC_FONT_DEFAULT,
  LYRIC_FONT_MAX,
  LYRIC_FONT_MIN,
  lyricFontStack,
  sanitizeLyricFontFamily,
} from '../../shared/lyrics'

function clock(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    provider: 'qqmusic',
    id: '0039MnYb0qxYhV',
    name: '晴天',
    position: 12.5,
    duration: 269,
    playing: true,
    at: 1_700_000_000_000,
    ...overrides,
  }
}

describe('isLyricClock', () => {
  it('accepts a sample the overlay can interpolate', () => {
    expect(isLyricClock(clock())).toBe(true)
  })

  it('accepts a paused song whose length is still unknown', () => {
    expect(isLyricClock(clock({ playing: false, duration: 0, position: 0 }))).toBe(true)
  })

  it('rejects a sample that cannot be trusted', () => {
    expect(isLyricClock(null)).toBe(false)
    expect(isLyricClock(clock({ playing: 'yes' }))).toBe(false)
    expect(isLyricClock(clock({ position: -1 }))).toBe(false)
    expect(isLyricClock(clock({ name: '   ' }))).toBe(false)
    expect(isLyricClock(clock({ id: '../nope' }))).toBe(false)
    expect(isLyricClock(clock({ at: Number.NaN }))).toBe(false)
  })
})

describe('clampLyricFont', () => {
  it('snaps to the step and stays inside the range', () => {
    expect(clampLyricFont(33)).toBe(34)
    expect(clampLyricFont(19)).toBe(20)
    expect(clampLyricFont(1)).toBe(LYRIC_FONT_MIN)
    expect(clampLyricFont(400)).toBe(LYRIC_FONT_MAX)
    expect(clampLyricFont(Number.NaN)).toBe(LYRIC_FONT_DEFAULT)
  })
})

describe('isLyricWindowState', () => {
  it('accepts the broadcast the capsule paints its button from', () => {
    expect(isLyricWindowState({ open: true, locked: false, fontSize: 34, fontFamily: '', faceFile: '' })).toBe(true)
    expect(isLyricWindowState({
      open: true,
      locked: false,
      fontSize: 34,
      fontFamily: '"Songti SC", serif',
      faceFile: 'MyFace.otf',
    })).toBe(true)
    expect(isLyricWindowState({ open: true, locked: false, fontSize: 34, fontFamily: '' })).toBe(false)
    expect(isLyricWindowState({ open: true, locked: false, fontFamily: '', faceFile: '' })).toBe(false)
  })
})

describe('lyricFontStack', () => {
  it('asks for nothing when neither a file nor a stack is chosen', () => {
    // Empty is the honest answer: the card then inherits `html`, which is already the
    // app face. Writing the floor out by hand would be equivalent today and would stop
    // following a future change to that inheritance.
    expect(lyricFontStack({ fontFamily: '', faceFile: '' })).toBe('')
  })

  it('floors a chosen stack on the app face, so a bad name cannot reach the browser default', () => {
    // Without the floor a stack that matches nothing (a font that was uninstalled, a
    // typo) resolves to the browser's default serif instead of the app's face.
    expect(lyricFontStack({ fontFamily: '"Songti SC", serif', faceFile: '' }))
      .toBe(`"Songti SC", serif, ${APP_FACE_VARIABLE}`)
  })

  it('puts the installed file first and keeps the stack as the fallback', () => {
    // The order is the whole point: a file that fails to load should degrade to the
    // listener's stack, not to nothing.
    expect(lyricFontStack({ fontFamily: 'serif', faceFile: 'Face.otf' }))
      .toBe(`"${LYRIC_FACE_FAMILY}", serif, ${APP_FACE_VARIABLE}`)
  })

  it('floors a file with no stack behind it, which is the broken-file case', () => {
    // A `FontFace` that failed to load registers no family, so the file's name matches
    // nothing and the floor is the only thing left. This is the whole reason it exists.
    expect(lyricFontStack({ fontFamily: '', faceFile: 'Broken.otf' }))
      .toBe(`"${LYRIC_FACE_FAMILY}", ${APP_FACE_VARIABLE}`)
  })

  it('collapses a stack that already names the installed family', () => {
    // The settings page writes the file's family into the list so its preview
    // matches; listing it twice would repeat the same entry.
    expect(lyricFontStack({ fontFamily: `"${LYRIC_FACE_FAMILY}", serif`, faceFile: 'Face.otf' }))
      .toBe(`"${LYRIC_FACE_FAMILY}", serif, ${APP_FACE_VARIABLE}`)
    expect(lyricFontStack({ fontFamily: `'${LYRIC_FACE_FAMILY}'`, faceFile: 'Face.otf' }))
      .toBe(`"${LYRIC_FACE_FAMILY}", ${APP_FACE_VARIABLE}`)
  })
})

describe('sanitizeLyricFontFamily', () => {
  it('keeps a family list a stylesheet would accept', () => {
    expect(sanitizeLyricFontFamily('"Songti SC", serif')).toBe('"Songti SC", serif')
    expect(sanitizeLyricFontFamily('  楷体  ')).toBe('楷体')
    expect(sanitizeLyricFontFamily('')).toBe('')
  })

  it('falls back to the inherited face for anything that is not a family list', () => {
    // Empty is a real value — "inherit the app face" — so a rejected string and an
    // empty one are deliberately the same answer.
    expect(sanitizeLyricFontFamily('serif; color: red')).toBe('')
    expect(sanitizeLyricFontFamily('serif}body{background:red')).toBe('')
    expect(sanitizeLyricFontFamily(null)).toBe('')
    expect(sanitizeLyricFontFamily(42)).toBe('')
  })

  it('rejects an over-long value instead of truncating it', () => {
    // Truncation could split a quoted family name, so the whole list falls back to
    // the inherited face. A stack that long is a paste, not a choice.
    expect(sanitizeLyricFontFamily('a'.repeat(400))).toBe('')
  })

  it('rejects an unbalanced quote, which would silently drop the declaration', () => {
    expect(sanitizeLyricFontFamily('"Songti SC, serif')).toBe('')
    expect(sanitizeLyricFontFamily('\'Songti SC\', serif')).toBe('\'Songti SC\', serif')
  })
})
