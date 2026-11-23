/**
 * Small shared helpers: hash33 (used by ptqrtoken / g_tk), guid generation
 * and defensive accessors for the loosely typed upstream JSON payloads.
 */

/** Hash33 algorithm used for `ptqrtoken` and the web `g_tk` CSRF token. */
export function hash33(input: string, seed = 0): number {
  let hash = seed
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash << 5) + hash + input.charCodeAt(i)
  }
  return hash & 0x7fffffff
}

/** Random 32-hex-char guid, mirroring the upstream `get_guid` convention. */
export function createGuid(): string {
  let out = ''
  for (let i = 0; i < 32; i += 1) {
    out += Math.floor(Math.random() * 16).toString(16)
  }
  return out
}

/** Default browser-like User-Agent reused by every upstream request. */
export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/124.0.0.0 Safari/537.36'

export type Json = Record<string, unknown>

/** Narrow an unknown value to a JSON object (empty object as fallback). */
export function asObject(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}
}

/** Narrow an unknown value to an array (empty array as fallback). */
export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

export function asString(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

export function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value !== '' && Number.isFinite(Number(value))) return Number(value)
  return null
}

/** Decode a base64 (utf-8) payload into text; returns null on failure. */
export function decodeBase64Utf8(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return null
  try {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(value, 'base64').toString('utf-8')
    }
    const binary = atob(value)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    return new TextDecoder('utf-8').decode(bytes)
  } catch {
    return null
  }
}

/** Base64-encode binary data without pulling in a Node-only dependency. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}
