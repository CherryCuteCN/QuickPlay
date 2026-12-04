/**
 * Cover urls, in the one form the renderer can actually display.
 *
 * Kept free of Electron and of the catalog so the rules can be tested directly —
 * they are ordinary string rules, and the bug they prevent (a blocked image that
 * paints the fallback glyph with no error anywhere) is invisible at runtime.
 *
 * The constraint is the packaged window's CSP: artwork is allowed only from
 * `https://y.gtimg.cn` and `https://y.qq.com`. QQ's playlist payloads report
 * their covers over plain `http:` — a live signed-in response returns, verbatim:
 *
 *     "picUrl": "http://y.gtimg.cn/mediastyle/y/img/cover_love_300.jpg"
 *     "picUrl": "http://y.gtimg.cn/music/photo_new/T002R500x500M000004ffeBl3bwMRx.jpg?n=1"
 *
 * so every cover crossing IPC is upgraded here first.
 */

import type { Song } from '@quickplay/providers'

/**
 * Upgrades a url to the scheme the page may fetch, or null when it is not one.
 *
 * A protocol-relative url (`//host/path`) is resolved too: the page has no base
 * origin for it under the app scheme, so it cannot be fetched as-is either.
 * Anything that is not absolute http(s) — a relative path, a `data:` url — is
 * rejected rather than passed through, because nothing downstream can use it.
 */
export function secureUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string')
    return null
  const trimmed = value.trim()
  if (trimmed.length === 0)
    return null
  const absolute = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed
  if (!/^https?:\/\//i.test(absolute))
    return null
  return absolute.replace(/^http:\/\//i, 'https://')
}

/** QQ serves album covers from a fixed CDN pattern keyed by album mid. */
const QQ_ALBUM_COVER = 'https://y.gtimg.cn/music/photo_new/T002R300x300M000'

/**
 * The cover for a catalog song.
 *
 * The catalog model deliberately carries no artwork — a `Song` is identity plus
 * display copy — but a list row needs one, so the provider's own album-cover
 * pattern is applied from the album mid. Built as `https:` from the start; this
 * exists so no caller has to remember that.
 */
export function songArtwork(song: Song): string | null {
  if (song.provider !== 'qqmusic')
    return secureUrl(song.album?.cover)
  // `mapAlbumRef` stores the album mid in `id`, which is what the CDN pattern
  // expects.
  const mid = song.album?.id ?? ''
  if (!/^[0-9A-Za-z]+$/.test(mid))
    return null
  return `${QQ_ALBUM_COVER}${mid}.jpg`
}
