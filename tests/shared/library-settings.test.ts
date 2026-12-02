/**
 * The library sheet's saved settings.
 *
 * Three facts live in one small file: which edge the window is parked on, which
 * platform its shelves are read from, and where the listener was last reading.
 * All three are read back by the main process before a window is placed, so a
 * damaged or partial file must never throw and must never move the panel, read
 * another platform, or resume the wrong screen by accident.
 *
 * The cases below are the ones a listener would actually notice:
 *
 * - A file written before the platform existed keeps its saved edge.
 * - An unknown platform falls back on its own, without discarding the edge.
 * - A file written before the view was saved keeps everything else.
 * - Anything unreadable is the defaults, not a failure.
 */

import { describe, expect, it } from 'vitest'
import { DEFAULT_LIBRARY_SETTINGS, DEFAULT_LIBRARY_VIEW, librarySettings, libraryView } from '../../shared/library'

describe('librarySettings', () => {
  it('keeps a complete, valid record', () => {
    expect(librarySettings({ side: 'left', provider: 'qqmusic', view: DEFAULT_LIBRARY_VIEW }))
      .toEqual({ side: 'left', provider: 'qqmusic', view: DEFAULT_LIBRARY_VIEW })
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
    expect(librarySettings({ side: 'left' }))
      .toEqual({ side: 'left', provider: DEFAULT_LIBRARY_SETTINGS.provider, view: DEFAULT_LIBRARY_VIEW })
  })

  it('keeps the saved platform when the edge is unreadable', () => {
    expect(librarySettings({ side: 'top', provider: 'qqmusic' }))
      .toEqual({ side: DEFAULT_LIBRARY_SETTINGS.side, provider: 'qqmusic', view: DEFAULT_LIBRARY_VIEW })
  })

  it('rejects a platform the catalog does not ship', () => {
    expect(librarySettings({ side: 'left', provider: 'spotify' }))
      .toEqual({ side: 'left', provider: DEFAULT_LIBRARY_SETTINGS.provider, view: DEFAULT_LIBRARY_VIEW })
  })

  it('keeps the saved view alongside the edge and the platform', () => {
    const view = { section: 'playlists' as const, playlist: { provider: 'qqmusic' as const, id: '201', name: '通勤' } }
    expect(librarySettings({ side: 'left', provider: 'qqmusic', view }))
      .toEqual({ side: 'left', provider: 'qqmusic', view })
  })

  it('defaults a fresh install to the right edge, the first platform, and the first shelf', () => {
    expect(DEFAULT_LIBRARY_SETTINGS).toEqual({ side: 'right', provider: 'qqmusic', view: DEFAULT_LIBRARY_VIEW })
    expect(DEFAULT_LIBRARY_VIEW).toEqual({ section: 'recent', playlist: null })
  })
})

describe('libraryView', () => {
  it('keeps a shelf with no playlist open', () => {
    expect(libraryView({ section: 'liked', playlist: null })).toEqual({ section: 'liked', playlist: null })
  })

  it('keeps an open playlist, name included', () => {
    expect(libraryView({ section: 'playlists', playlist: { provider: 'qqmusic', id: '201', name: '通勤' } }))
      .toEqual({ section: 'playlists', playlist: { provider: 'qqmusic', id: '201', name: '通勤' } })
  })

  it('tolerates a playlist saved without a name', () => {
    expect(libraryView({ section: 'playlists', playlist: { provider: 'qqmusic', id: '201' } }))
      .toEqual({ section: 'playlists', playlist: { provider: 'qqmusic', id: '201', name: '' } })
  })

  it('defaults an unreadable view', () => {
    for (const value of [null, undefined, 'recent', 42, {}])
      expect(libraryView(value)).toEqual(DEFAULT_LIBRARY_VIEW)
  })

  it('drops a playlist whose section is missing, so Back has somewhere to land', () => {
    expect(libraryView({ playlist: { provider: 'qqmusic', id: '201', name: '通勤' } }))
      .toEqual({ section: DEFAULT_LIBRARY_VIEW.section, playlist: null })
  })

  it('drops a playlist on a platform the catalog does not ship', () => {
    expect(libraryView({ section: 'playlists', playlist: { provider: 'spotify', id: '201', name: 'x' } }))
      .toEqual({ section: 'playlists', playlist: null })
  })

  it('drops a playlist id that the request validator would reject', () => {
    expect(libraryView({ section: 'playlists', playlist: { provider: 'qqmusic', id: 'a/b', name: 'x' } }))
      .toEqual({ section: 'playlists', playlist: null })
  })

  it('keeps the shelf even when the playlist in the same record is unusable', () => {
    expect(libraryView({ section: 'liked', playlist: { provider: 'qqmusic' } }))
      .toEqual({ section: 'liked', playlist: null })
  })
})
