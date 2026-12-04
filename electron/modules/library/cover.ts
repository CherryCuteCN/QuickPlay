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
import { getProvider } from '@quickplay/providers/registry'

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

export function songArtwork(song: Song): string | null {
  const provider = getProvider(song.provider)
  return provider?.albumArtwork
    ? provider.albumArtwork(song.album?.id)
    : secureUrl(song.album?.cover)
}
