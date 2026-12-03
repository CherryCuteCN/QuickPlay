import { Readable } from 'node:stream'
import type { IncomingMessage } from 'node:http'
import { PLUGIN_SONG_ID } from './index.js'
import { openPluginResponse } from './network.js'
import { providerUrl } from './provider.js'
import type { MusicPluginManifest } from './manifest.js'
import type { ActivePlugin } from './store.js'

const MAX_AUDIO_BYTES = 256 * 1024 * 1024
const AUDIO_TYPES = new Set(['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/flac', 'audio/ogg', 'audio/wav', 'audio/webm'])

export function validRange(value: string): boolean {
  const match = /^bytes=(\d{1,9})?-(\d{1,9})?$/.exec(value)
  if (!match || (!match[1] && !match[2]))
    return false
  return match[1] ? (!match[2] || Number(match[1]) <= Number(match[2])) : Number(match[2]) > 0
}

export function pluginAudioHeaders(upstream: Pick<IncomingMessage, 'headers' | 'statusCode'>, range: string | null): Headers | null {
  const type = upstream.headers['content-type']?.split(';')[0]?.trim().toLowerCase()
  const length = Number(upstream.headers['content-length'])
  const contentRange = upstream.headers['content-range']
  const status = range ? 206 : 200
  if (!type || !AUDIO_TYPES.has(type) || upstream.statusCode !== status
    || (upstream.headers['content-encoding'] && upstream.headers['content-encoding'] !== 'identity')
    || !Number.isSafeInteger(length) || length <= 0 || length > MAX_AUDIO_BYTES)
    return null
  const headers = new Headers({
    'content-type': type,
    'content-length': String(length),
    'cache-control': 'no-store',
    'accept-ranges': 'bytes',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox; frame-ancestors 'none'",
  })
  if (range) {
    const match = /^bytes (\d{1,9})-(\d{1,9})\/(\d{1,9})$/.exec(contentRange ?? '')
    if (!match || !validRange(range))
      return null
    const start = Number(match[1])
    const end = Number(match[2])
    const total = Number(match[3])
    const [requestedStart, requestedEnd] = range.slice(6).split('-')
    const expectedStart = requestedStart ? Number(requestedStart) : Math.max(0, total - Number(requestedEnd))
    const expectedEnd = requestedStart && requestedEnd ? Math.min(total - 1, Number(requestedEnd)) : total - 1
    if (total > MAX_AUDIO_BYTES || start > end || start !== expectedStart || end !== expectedEnd
      || end - start + 1 !== length)
      return null
    headers.set('content-range', contentRange!)
  }
  return headers
}

export async function pluginAudioResponse(
  active: ActivePlugin<MusicPluginManifest>,
  song: string,
  range: string | null,
  cancellation: AbortSignal,
): Promise<Response> {
  if (!PLUGIN_SONG_ID.test(song) || active.signal.aborted)
    return new Response(null, { status: 404 })
  if (range !== null && !validRange(range))
    return new Response(null, { status: 416 })

  const { manifest, signal } = active
  const target = providerUrl(manifest, manifest.capabilities.musicProvider.audio, { id: song })
  let upstream: IncomingMessage | undefined
  try {
    upstream = await openPluginResponse(target, range ? { range } : {}, 300_000, AbortSignal.any([signal, cancellation]))
    signal.throwIfAborted()
    const headers = pluginAudioHeaders(upstream, range)
    if (!headers) {
      upstream.destroy()
      return new Response(null, { status: upstream.statusCode === 416 ? 416 : 502 })
    }
    // Node's fetch and stream adapter use the same Web stream implementation.
    const body = Readable.toWeb(upstream) as unknown as ReadableStream<Uint8Array>
    return new Response(body, { status: range ? 206 : 200, headers })
  }
  catch {
    upstream?.destroy()
    return new Response(null, { status: 502 })
  }
}
