/**
 * Cover urls have to be `https:` before they reach the renderer.
 *
 * The packaged window's CSP allows artwork only from `https://y.gtimg.cn` and
 * `https://y.qq.com`, and QQ's playlist payloads report their covers over plain
 * `http:` — a live signed-in response returns, verbatim:
 *
 *     "picUrl": "http://y.gtimg.cn/mediastyle/y/img/cover_love_300.jpg"
 *     "picUrl": "http://y.gtimg.cn/music/photo_new/T002R500x500M000004ffeBl3bwMRx.jpg?n=1"
 *
 * A blocked image paints the fallback glyph with no error anywhere, which is
 * exactly how "playlists have no covers" looked while the urls were present the
 * whole time. The search palette has always upgraded its covers; these pin that
 * the library path does too.
 */

import { describe, expect, it } from 'vitest'
import { secureUrl, songArtwork } from '../../electron/modules/library/cover'

describe('cover urls', () => {
  it('upgrades the plain http urls the playlist list reports', () => {
    expect(secureUrl('http://y.gtimg.cn/mediastyle/y/img/cover_love_300.jpg'))
      .toBe('https://y.gtimg.cn/mediastyle/y/img/cover_love_300.jpg')
  })

  it('upgrades a user playlist cover that carries a query string', () => {
    expect(secureUrl('http://y.gtimg.cn/music/photo_new/T002R500x500M000001dsdUE2FtT8e.jpg?n=1'))
      .toBe('https://y.gtimg.cn/music/photo_new/T002R500x500M000001dsdUE2FtT8e.jpg?n=1')
  })

  it('leaves an already secure url alone', () => {
    expect(secureUrl('https://y.gtimg.cn/music/photo_new/T002R300x300M000abc.jpg'))
      .toBe('https://y.gtimg.cn/music/photo_new/T002R300x300M000abc.jpg')
  })

  it('resolves a protocol-relative url, which the page also cannot fetch as-is', () => {
    expect(secureUrl('//y.gtimg.cn/a.jpg')).toBe('https://y.gtimg.cn/a.jpg')
  })

  it('rejects anything that is not an absolute http url', () => {
    expect(secureUrl(null)).toBeNull()
    expect(secureUrl(undefined)).toBeNull()
    expect(secureUrl('')).toBeNull()
    expect(secureUrl('   ')).toBeNull()
    expect(secureUrl('/relative/cover.jpg')).toBeNull()
    expect(secureUrl('data:image/png;base64,AAA')).toBeNull()
  })
})

describe('song artwork', () => {
  function song(overrides: Record<string, unknown> = {}) {
    return {
      provider: 'qqmusic',
      id: '00256shB4BZSui',
      name: '心做し',
      artists: [{ provider: 'qqmusic', id: '001t94rh4OpQn0', name: '双笙' }],
      album: { provider: 'qqmusic', id: '001TxaCH02ZxJm', name: '心做し' },
      duration: 268,
      membership: 'free',
      highlight: null,
      ...overrides,
    } as never
  }

  it('builds the CDN url from the album mid, already https', () => {
    expect(songArtwork(song())).toBe('https://y.gtimg.cn/music/photo_new/T002R300x300M000001TxaCH02ZxJm.jpg')
  })

  it('has no cover when the album is missing or its mid is not a mid', () => {
    expect(songArtwork(song({ album: null }))).toBeNull()
    expect(songArtwork(song({ album: { provider: 'qqmusic', id: '', name: '' } }))).toBeNull()
    expect(songArtwork(song({ album: { provider: 'qqmusic', id: '../evil', name: 'x' } }))).toBeNull()
  })

  it('has no cover for a provider it does not know the CDN of', () => {
    expect(songArtwork(song({ provider: 'other' }))).toBeNull()
  })
})
