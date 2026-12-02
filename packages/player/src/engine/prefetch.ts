/**
 * Warming the next track before it is asked for.
 *
 * A queue's weakest moment is the gap between "this song ended" and "the next
 * one is audible": the host has to sign a url, and the CDN has to serve its
 * first range. Both can be done while the current song is still playing, and
 * that is all this file does.
 *
 * The warmed element is deliberately **not** handed to the engine as the
 * playback source. Its only job is to pull bytes into Chromium's media cache
 * (and into the provider's edge), so the real element's first ranged request
 * comes back immediately. Keeping it separate means a warmed url that expired
 * — or that the next track never actually plays because the listener skipped
 * elsewhere — can be thrown away without any risk of the engine attaching a
 * stale source.
 */

import type { AudioElementLike } from '../platform/audio'
import { normalizeMediaUrl } from './stream'

/** How long a warmed url stays worth anything; signed urls expire on the clock. */
const PREFETCH_TTL_MS = 5 * 60_000

export interface Prefetcher {
  /** Start downloading `url` in the background, replacing any previous warm-up. */
  warm(url: string): void
  /** Drop the warm-up and release the element. */
  clear(): void
  destroy(): void
}

export interface PrefetchOptions {
  /**
   * Builds the warm-up element. Called lazily, on the first warm-up that needs
   * one, and then reused for every later one.
   */
  createAudio: () => AudioElementLike
  /**
   * Rejects an element the caller cannot lend.
   *
   * A host that hands back one shared element would have the prefetcher steal
   * the playback source out from under the engine; the caller passes the
   * identity check and a warm-up that would collide is simply skipped.
   */
  reject?: (candidate: AudioElementLike) => boolean
  /** How long a warm-up may live before it is dropped. */
  ttlMs?: number
}

export function createPrefetcher(options: PrefetchOptions): Prefetcher {
  const ttlMs = options.ttlMs ?? PREFETCH_TTL_MS
  /** The one throwaway element, built on first use and kept between warm-ups. */
  let element: AudioElementLike | null = null
  /** Url currently being pulled, '' when idle. */
  let warming = ''
  let expiry: ReturnType<typeof setTimeout> | null = null
  /** A caller whose factory is unusable must not be retried on every track. */
  let unusable = false

  function ensure(): AudioElementLike | null {
    if (element)
      return element
    if (unusable)
      return null
    let candidate: AudioElementLike
    try {
      candidate = options.createAudio()
    }
    catch {
      // No spare element is not an error: prefetching is an optimisation.
      unusable = true
      return null
    }
    if (options.reject?.(candidate)) {
      unusable = true
      return null
    }
    element = candidate
    return element
  }

  /** Stops the current download but keeps the element for the next warm-up. */
  function stop(): void {
    if (expiry !== null) {
      clearTimeout(expiry)
      expiry = null
    }
    if (!element || !warming)
      return
    warming = ''
    try {
      // Clearing `src` is what aborts the fetch; pausing first stops a host
      // that had already started decoding from emitting anything after.
      element.pause()
      element.src = ''
    }
    catch {
      // A torn-down element is exactly what was wanted; never let it throw.
    }
  }

  return {
    warm(url) {
      const target = normalizeMediaUrl(url)
      if (!target || target === warming)
        return
      stop()
      const audio = ensure()
      if (!audio)
        return
      warming = target
      try {
        // Muted and never played: this element must not make a sound, it only
        // pulls bytes. `preload = 'auto'` is what makes `load()` fetch ahead
        // instead of stopping at metadata.
        audio.preload = 'auto'
        audio.volume = 0
        audio.muted = true
        audio.src = target
        audio.load()
      }
      catch {
        stop()
        return
      }
      expiry = setTimeout(stop, ttlMs)
    },
    clear: stop,
    destroy() {
      stop()
      element = null
      unusable = true
    },
  }
}
