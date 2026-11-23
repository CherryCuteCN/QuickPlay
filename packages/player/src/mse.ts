/**
 * Media Source Extensions capabilities.
 *
 * Two different questions get conflated in practice: whether the runtime can
 * play a file at all (a `<audio src>` question) and whether it can play the same
 * media through MSE, fed as segments. Streaming services need the second, and
 * the answer differs per host and per codec. Everything here reads the live
 * environment, so a renderer on another platform/Electron version reports its
 * own truth instead of a value baked in at build time.
 */

/** Mime types the desktop hosts are expected to serve, with nothing hardcoded about support. */
export const MSE_AUDIO_TYPES = [
  // MPEG audio byte streams: no `codecs` parameter is allowed for these.
  'audio/mpeg',
  'audio/aac',
  'audio/mp4;codecs="mp4a.40.2"',
  'audio/mp4;codecs="mp4a.40.5"',
  'audio/webm;codecs="opus"',
  'audio/ogg;codecs="opus"',
  'audio/flac',
] as const

interface MediaSourceGlobal {
  isTypeSupported?: (type: string) => boolean
}

function mediaSourceApi(): MediaSourceGlobal | null {
  const api = (globalThis as { MediaSource?: MediaSourceGlobal }).MediaSource
  return api && typeof api.isTypeSupported === 'function' ? api : null
}

/** True when the runtime exposes MSE at all. */
export function mseAvailable(): boolean {
  return mediaSourceApi() !== null
}

/**
 * True when MSE can build a `SourceBuffer` for `type`.
 *
 * A `false` answer is definitive; a `true` answer only means "probably", so a
 * caller still has to handle an append failing at runtime.
 */
export function supportsMseType(type: string): boolean {
  const api = mediaSourceApi()
  if (!api?.isTypeSupported)
    return false
  try {
    return api.isTypeSupported(type)
  }
  catch {
    return false
  }
}

/** The subset of {@link MSE_AUDIO_TYPES} this runtime can stream through MSE. */
export function streamableAudioTypes(): string[] {
  return MSE_AUDIO_TYPES.filter(type => supportsMseType(type))
}
