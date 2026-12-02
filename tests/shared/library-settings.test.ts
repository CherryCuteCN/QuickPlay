/**
 * The library sheet's saved settings.
 *
 * Two facts live in one small file: which edge the window is parked on, and
 * which platform its shelves are read from. Both are read back by the main
 * process before a window is placed, so a damaged or partial file must never
 * throw and must never move the panel or read another platform by accident.
 *
 * The cases below are the ones a listener would actually notice:
 *
 * - A file written before the platform existed keeps its saved edge.
 * - An unknown platform falls back on its own, without discarding the edge.
 * - Anything unreadable is the defaults, not a failure.
 */

import { describe, expect, it } from 'vitest'
import { DEFAULT_LIBRARY_SETTINGS, librarySettings } from '../../shared/library'

describe('librarySettings', () => {
  it('keeps a complete, valid record', () => {
    expect(librarySettings({ side: 'left', provider: 'qqmusic' })).toEqual({ side: 'left', provider: 'qqmusic' })
  })

  it('defaults an empty record', () => {
    expect(librarySettings(null)).toEqual(DEFAULT_LIBRARY_SETTINGS)
    expect(librarySettings(undefined)).toEqual(DEFAULT_LIBRARY_SETTINGS)
    expect(librarySettings({})).toEqual(DEFAULT_LIBRARY_SETTINGS)
  })

  it('defaults a non-object', () => {
    for (const value of ['left', 42, [], true])
      expect(librarySettings(value)).toEqual(DEFAULT_LIBRARY_SETTINGS)
  })

  it('keeps the saved edge when the platform was never stored', () => {
    expect(librarySettings({ side: 'left' })).toEqual({ side: 'left', provider: DEFAULT_LIBRARY_SETTINGS.provider })
  })

  it('keeps the saved platform when the edge is unreadable', () => {
    expect(librarySettings({ side: 'top', provider: 'qqmusic' }))
      .toEqual({ side: DEFAULT_LIBRARY_SETTINGS.side, provider: 'qqmusic' })
  })

  it('rejects a platform the catalog does not ship', () => {
    expect(librarySettings({ side: 'left', provider: 'spotify' }))
      .toEqual({ side: 'left', provider: DEFAULT_LIBRARY_SETTINGS.provider })
  })

  it('defaults a fresh install to the right edge and the first platform', () => {
    expect(DEFAULT_LIBRARY_SETTINGS).toEqual({ side: 'right', provider: 'qqmusic' })
  })
})
