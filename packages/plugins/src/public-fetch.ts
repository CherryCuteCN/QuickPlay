import { isIP } from 'node:net'
import type { IncomingMessage } from 'node:http'
import { publicOrigin, record } from './manifest.js'
import { openPublicResponse } from './network.js'

const REQUEST_LIMIT = 2 * 1024 * 1024
const RESPONSE_LIMIT = 8 * 1024 * 1024
const METADATA_LIMIT = 16 * 1024
const MAX_REDIRECTS = 4
const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
const blockedHeaders = /^(?:cookie2?|host|origin|referer|connection|keep-alive|content-length|transfer-encoding|trailer|upgrade|te|expect|accept-encoding|forwarded|x-forwarded-.*|x-real-ip|proxy-.*|sec-.*)$/i
const responseHeaders = /^(?:content-type|content-language|etag|last-modified|retry-after|link|content-range|accept-ranges|x-(?!content-type-options$|frame-options$)[a-z0-9-]+)$/i
const redirectStatus = new Set([301, 302, 303, 307, 308])

export interface PublicFetchRequest {
  url: URL
  method: string
  headers: Record<string, string>
  body?: Uint8Array
  redirect: 'follow' | 'error' | 'manual'
}

function targetUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || value.length > 4096 || Array.from(value).some(character => character <= ' ' || character === '\x7f'))
    return null
  const url = URL.parse(value)
  if (!url || url.username || url.password || isIP(url.hostname) || !publicOrigin(url.origin))
    return null
  url.hash = ''
  return url
}

function parseHeaders(value: unknown): Record<string, string> | null {
  if (!Array.isArray(value) || value.length > 40)
    return null
  const result: Record<string, string> = Object.create(null) as Record<string, string>
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length !== 2)
      return null
    const [rawName, field] = pair
    if (typeof rawName !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,80}$/.test(rawName)
      || typeof field !== 'string' || field.length > 4096 || /[^\t\x20-\x7e\x80-\xff]/.test(field))
      return null
    const name = rawName.toLowerCase()
    if (!blockedHeaders.test(name))
      result[name] = field
  }
  return result
}

export function parsePublicFetch(meta: unknown, body: Uint8Array): PublicFetchRequest | null {
  const fields = record(meta)
  const url = targetUrl(fields?.url)
  const headers = parseHeaders(fields?.headers)
  const method = fields?.method
  const redirect = fields?.redirect
  if (!url || !headers || typeof method !== 'string' || !methods.has(method)
    || (redirect !== 'follow' && redirect !== 'error' && redirect !== 'manual')
    || body.length > REQUEST_LIMIT || ((method === 'GET' || method === 'HEAD') && body.length > 0))
    return null
  if (body.length > 0)
    headers['content-length'] = String(body.length)
  return { url, method, headers, body: body.length > 0 ? body : undefined, redirect }
}

async function readPublicFetch(request: Request, signal: AbortSignal): Promise<PublicFetchRequest | null> {
  const reader = request.body?.getReader()
  if (!reader)
    return null
  const chunks: Uint8Array[] = []
  let size = 0
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    signal.throwIfAborted()
    for (;;) {
      const part = await reader.read()
      if (part.done)
        break
      size += part.value.length
      if (size > REQUEST_LIMIT + METADATA_LIMIT + 1) {
        await reader.cancel()
        return null
      }
      chunks.push(part.value)
    }
  }
  finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
  signal.throwIfAborted()

  const payload = Buffer.concat(chunks, size)
  const separator = payload.indexOf(10)
  if (separator < 1 || separator > METADATA_LIMIT)
    return null
  try {
    return parsePublicFetch(JSON.parse(payload.subarray(0, separator).toString('utf8')), payload.subarray(separator + 1))
  }
  catch {
    return null
  }
}

function redirected(request: PublicFetchRequest, status: number, location: string): PublicFetchRequest | null {
  const base = URL.parse(location, request.url)
  const url = targetUrl(base?.href)
  if (!url)
    return null
  const headers = { ...request.headers }
  const toGet = (status === 303 && request.method !== 'HEAD')
    || ((status === 301 || status === 302) && request.method === 'POST')
  const method = toGet ? 'GET' : request.method
  const body = toGet ? undefined : request.body
  if (toGet) {
    delete headers['content-type']
    delete headers['content-length']
  }
  if (url.origin !== request.url.origin) {
    if (body || (method !== 'GET' && method !== 'HEAD'))
      return null
    for (const name of Object.keys(headers)) {
      if (name !== 'accept' && name !== 'accept-language' && name !== 'range')
        delete headers[name]
    }
  }
  return { ...request, url, headers, body, method }
}

const baseHeaders = {
  'access-control-allow-origin': '*',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; sandbox",
}

function failed(status: number): Response {
  return new Response(null, { status, headers: { ...baseHeaders, 'x-quickplay-fetch-error': '1', 'access-control-expose-headers': 'x-quickplay-fetch-error' } })
}

async function readPublicResponse(
  response: IncomingMessage,
  request: PublicFetchRequest,
  redirected: boolean,
): Promise<Response> {
  const status = response.statusCode
  if (!status || status < 200 || status > 599
    || (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity')
    || Number(response.headers['content-length']) > RESPONSE_LIMIT)
    return failed(502)

  const headers = new Headers(baseHeaders)
  for (const [name, value] of Object.entries(response.headers)) {
    if (typeof value === 'string' && responseHeaders.test(name) && !name.startsWith('x-quickplay-'))
      headers.set(name, value)
  }
  headers.set('x-quickplay-response-url', request.url.href)
  headers.set('x-quickplay-redirected', redirected ? '1' : '0')
  headers.set('access-control-expose-headers', [...headers.keys()].join(', '))

  if (request.method === 'HEAD' || status === 204 || status === 205 || status === 304)
    return new Response(null, { status, headers })

  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > RESPONSE_LIMIT)
      return failed(502)
    chunks.push(chunk)
  }
  return new Response(Buffer.concat(chunks, size), { status, headers })
}

export async function servePublicFetch(request: Request, signal: AbortSignal): Promise<Response> {
  if (request.method !== 'POST')
    return failed(405)
  const cancellation = AbortSignal.any([signal, request.signal, AbortSignal.timeout(15_000)])
  try {
    let target = await readPublicFetch(request, cancellation)
    if (!target)
      return failed(400)
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const upstream = await openPublicResponse(target.url, target, cancellation)
      try {
        if (!redirectStatus.has(upstream.statusCode ?? 0) || !upstream.headers.location)
          return await readPublicResponse(upstream, target, hop > 0)
        if (target.redirect === 'manual')
          return new Response(null, { status: upstream.statusCode, headers: baseHeaders })
        if (target.redirect === 'error' || hop === MAX_REDIRECTS)
          return failed(502)
        target = redirected(target, upstream.statusCode!, upstream.headers.location)
        if (!target)
          return failed(400)
      }
      finally {
        upstream.destroy()
      }
    }
  }
  catch {
    return failed(cancellation.aborted ? 504 : 502)
  }
  return failed(502)
}
