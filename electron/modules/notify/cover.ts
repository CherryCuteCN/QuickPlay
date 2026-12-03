/**
 * Cover art for a system notification.
 *
 * A notification is drawn by the OS, outside the renderer, so it cannot reach a
 * `blob:` url or the app's own CSP — the bytes have to be fetched here and
 * handed over as an image. This is entirely optional decoration: a track with no
 * cover, a slow CDN, or an offline machine all end with the same outcome, a
 * banner with no artwork, which is why every failure below is swallowed.
 */

import { nativeImage, net } from 'electron'
import { ARTWORK_ORIGINS } from '../host/csp.js'

/** Longest a cover fetch may take before the banner is posted without it. */
const FETCH_TIMEOUT_MS = 3000
/** A cover larger than this is not a cover; refusing it keeps the cache bounded. */
const MAX_COVER_BYTES = 4 * 1024 * 1024
/**
 * How many covers stay decoded in memory.
 *
 * Decoded images are the expensive part (a 500px cover is hundreds of KB as a
 * bitmap), and a listener skipping through a playlist would otherwise keep every
 * cover of the session alive. Far more than a banner ever needs.
 */
const CACHE_LIMIT = 16

/** Decoded covers by url, oldest first (Map preserves insertion order). */
const cache = new Map<string, Electron.NativeImage>()

function remember(url: string, image: Electron.NativeImage): void {
  cache.set(url, image)
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next()
    if (oldest.done)
      break
    cache.delete(oldest.value)
  }
}

/** The cover for `url`, or null when it cannot be shown. Never throws. */
export async function coverImage(url: string | null): Promise<Electron.NativeImage | null> {
  if (!url)
    return null
  const parsed = URL.parse(url)
  if (!parsed || parsed.username || parsed.password || !ARTWORK_ORIGINS.includes(parsed.origin))
    return null
  const cached = cache.get(url)
  if (cached)
    return cached
  try {
    const response = await net.fetch(parsed.href, {
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      return null
    }

    const chunks: Uint8Array[] = []
    let size = 0
    const reader = response.body.getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done)
        break
      size += value.byteLength
      if (size > MAX_COVER_BYTES) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
    if (size === 0)
      return null
    const image = nativeImage.createFromBuffer(Buffer.concat(chunks, size))
    // A response that is not an image (an error page, a redirect to html)
    // decodes to an empty image rather than failing.
    if (image.isEmpty())
      return null
    remember(url, image)
    return image
  }
  catch {
    return null
  }
}
