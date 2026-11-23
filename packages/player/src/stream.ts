/**
 * How a track's media bytes reach the audio element.
 *
 * Online services hand out one of two shapes: a plain progressive file (QQ
 * Music serves mp3 / m4a / flac through a signed CDN url) or an adaptive
 * playlist that has to be fetched, demuxed and pushed through Media Source
 * Extensions (HLS today, and the same door opens for DASH later). The engine
 * only cares that a url is `open()`ed and later torn down, so both shapes sit
 * behind one handle.
 *
 * A handle is tied to the url it was opened with. Signed urls expire, so a
 * retry always opens a new handle rather than reusing one — nothing here tries
 * to be reusable.
 */

import type { AudioElementLike } from './audio'

export type StreamFormat = 'progressive' | 'hls'

export interface StreamErrorMessage {
  /** Human-readable reason, already free of hls.js internals. */
  message: string
  /** True when a second attempt with a freshly signed url may succeed. */
  retryable: boolean
}

export interface OpenStreamOptions {
  /** Report of a fatal adaptive-loader failure; the engine re-resolves and retries. */
  onFatal?: (error: StreamErrorMessage) => void
}

export interface StreamHandle {
  readonly format: StreamFormat
  /** Url the handle was opened with, after normalization. */
  readonly url: string
  destroy(): void
}

const HLS_PATTERN = /\.m3u8(?:$|[?#])/i

export function detectStreamFormat(url: string): StreamFormat {
  return HLS_PATTERN.test(url) ? 'hls' : 'progressive'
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

function asMediaElement(audio: AudioElementLike): (AudioElementLike & HTMLMediaElement) | null {
  if (typeof HTMLMediaElement === 'undefined')
    return null
  return audio instanceof HTMLMediaElement ? audio : null
}

/**
 * Attaches `url` to `audio`.
 *
 * Progressive media is a plain `src` assignment, which every host supports.
 * HLS needs hls.js: Chromium on macOS/Windows/Linux can play fragmented mp4 but
 * not the MPEG-TS segments most services serve, so the library demuxes and feeds
 * Media Source Extensions itself. It is imported lazily — a session that only
 * plays plain mp3 never downloads the loader.
 */
export async function openStream(
  audio: AudioElementLike,
  url: string,
  options: OpenStreamOptions = {},
): Promise<StreamHandle> {
  const target = normalizeMediaUrl(url)
  if (detectStreamFormat(target) === 'hls') {
    const element = asMediaElement(audio)
    if (element) {
      const handle = await openHls(element, target, options)
      if (handle)
        return handle
    }
  }
  return openProgressive(audio, target)
}

function openProgressive(audio: AudioElementLike, url: string): StreamHandle {
  audio.src = url
  audio.load()
  return {
    format: 'progressive',
    url,
    destroy() {
      audio.pause()
      audio.src = ''
    },
  }
}

interface HlsLike {
  attachMedia(media: HTMLMediaElement): void
  loadSource(url: string): void
  destroy(): void
  on(event: string, handler: (event: string, data: unknown) => void): void
}

interface HlsConstructor {
  new (config?: Record<string, unknown>): HlsLike
  isSupported(): boolean
  Events: { ERROR: string }
  ErrorTypes: { NETWORK_ERROR: string }
}

async function openHls(
  audio: AudioElementLike & HTMLMediaElement,
  url: string,
  options: OpenStreamOptions,
): Promise<StreamHandle | null> {
  let module: { default?: HlsConstructor }
  try {
    module = (await import('hls.js')) as unknown as { default?: HlsConstructor }
  }
  catch {
    // No loader available: let the element try the playlist url directly.
    return null
  }
  const Hls = module.default
  if (!Hls?.isSupported())
    return null

  const instance = new Hls({
    // Music has no video track, and a worker costs a round trip per track.
    enableWorker: false,
    // Buffering far ahead is wasted on a seek-heavy music queue.
    maxBufferLength: 30,
  })

  instance.on(Hls.Events.ERROR, (_event, data) => {
    const detail = data as { fatal?: boolean, type?: string, details?: string } | null
    if (!detail?.fatal)
      return
    options.onFatal?.({
      message: detail.details ?? 'stream failed',
      retryable: detail.type === Hls.ErrorTypes.NETWORK_ERROR,
    })
  })

  instance.attachMedia(audio)
  instance.loadSource(url)

  return {
    format: 'hls',
    url,
    destroy() {
      instance.destroy()
      audio.pause()
      audio.src = ''
    },
  }
}
