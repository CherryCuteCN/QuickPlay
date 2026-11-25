/**
 * How a track's media bytes reach the audio element.
 *
 * Music providers hand out one shape: a plain progressive file (QQ Music serves
 * mp3 / m4a / flac through a signed CDN url). A single track is a few megabytes
 * and a quality change is a different file entirely, so there is nothing to
 * segment and no manifest to follow — the element's own loader downloads,
 * buffers, and decodes it, and a retry simply opens a fresh url.
 *
 * That is why there is no Media Source Extensions path here. MSE only pays off
 * when the caller has to own the byte stream: adaptive ladders, live streams,
 * long-form files, or DRM. Those all need a segment fetcher, a `MediaSource`
 * handle, and a `StreamHandle` that accepts appended data — none of which this
 * contract has, and `stream.test.ts` pins the behaviour it does guarantee.
 */

import type { AudioElementLike } from '../platform/audio'

export interface StreamHandle {
  /** Url the handle was opened with, after normalization. */
  readonly url: string
  destroy(): void
}

/**
 * Upgrades a provider url to https.
 *
 * Services sign `http://` stream urls, but the renderer runs on a secure
 * `app://` origin, where insecure media is blocked as mixed content. Every
 * mainstream music CDN answers on https for the same path.
 */
export function normalizeMediaUrl(url: string): string {
  const trimmed = url.trim()
  const absolute = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed
  return absolute.replace(/^http:\/\//i, 'https://')
}

/**
 * Attaches `url` to `audio` and starts loading it.
 *
 * The element does the rest: it issues ranged requests, buffers ahead, and
 * decodes as it goes, so nothing here needs to know about containers or
 * segment boundaries.
 */
export function openStream(audio: AudioElementLike, url: string): StreamHandle {
  const target = normalizeMediaUrl(url)
  audio.src = target
  audio.load()
  return {
    url: target,
    destroy() {
      audio.pause()
      audio.src = ''
    },
  }
}
