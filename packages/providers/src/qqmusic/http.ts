/**
 * Low-level HTTP layer for the QQ Music provider.
 *
 * Two request flavors live here:
 * - `musicuRequest`: POST to `u.y.qq.com/cgi-bin/musicu.fcg` with the web
 *   `comm` envelope (no zzc signature needed on the web platform).
 * - plain GET/POST helpers used by fcgi endpoints.
 */

import { credentialToCookieHeader, type QQMusicCredential } from './credential'
import { asNumber, asObject, asString, DEFAULT_USER_AGENT, hash33, type Json } from './utils'

export const MUSICU_URL = 'https://u.y.qq.com/cgi-bin/musicu.fcg'

export interface HttpRequestOptions {
  /** Extra headers, merged over the defaults. */
  headers?: Json
  /** Force specific cookies (Cookie header value); overrides the jar. */
  cookie?: string
  /** Abort after this many ms (default 15000). */
  timeoutMs?: number
  /** Follow redirects (default true; disable for manual Location handling). */
  redirect?: 'follow' | 'manual'
}

export interface HttpAgentOptions {
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

/** Minimal cookie jar collecting Set-Cookie values across requests. */
export class CookieJar {
  private values = new Map<string, string>()

  set(name: string, value: string): void {
    this.values.set(name, value)
  }

  get(name: string): string | undefined {
    return this.values.get(name)
  }

  /** Capture Set-Cookie headers from a fetch Response. */
  capture(response: Response): void {
    const headers = 'getSetCookie' in response.headers && typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : []
    for (const raw of headers) {
      const [pair] = raw.split(';')
      const eq = pair.indexOf('=')
      if (eq <= 0) continue
      const name = pair.slice(0, eq).trim()
      const value = pair.slice(eq + 1).trim()
      if (value) this.values.set(name, value)
    }
  }

  header(): string {
    return [...this.values.entries()].map(([name, value]) => `${name}=${value}`).join('; ')
  }

  clear(): void {
    this.values.clear()
  }
}

export interface HttpAgent {
  get(url: string, query?: Json | null, options?: HttpRequestOptions): Promise<Response>
  postForm(url: string, data: Json, options?: HttpRequestOptions): Promise<Response>
}

export function createHttpAgent(jar: CookieJar, options: HttpAgentOptions = {}): HttpAgent {
  const defaultTimeout = options.timeoutMs ?? 15000
  const fetchImpl = options.fetchImpl ?? fetch

  async function request(url: string, init: RequestInit, requestOptions: HttpRequestOptions = {}): Promise<Response> {
    const timeoutMs = requestOptions.timeoutMs ?? defaultTimeout
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const headers = new Headers(
        (init.headers ?? requestOptions.headers ?? {}) as Record<string, string>,
      )
      headers.set('User-Agent', headers.get('User-Agent') ?? DEFAULT_USER_AGENT)
      headers.set('Cookie', requestOptions.cookie ?? jar.header())
      const response = await fetchImpl(url, {
        ...init,
        headers,
        redirect: requestOptions.redirect ?? 'follow',
        signal: controller.signal,
      })
      jar.capture(response)
      return response
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    async get(url, query, options) {
      const search = query
        ? new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)])).toString()
        : ''
      return request(search ? `${url}${url.includes('?') ? '&' : '?'}${search}` : url, {method: 'GET'}, options)
    },
    async postForm(url, data, options) {
      const body = new URLSearchParams()
      for (const [key, value] of Object.entries(data)) {
        if (value !== undefined && value !== null) body.set(key, String(value))
      }
      return request(
        url,
        {
          method: 'POST',
          body,
          headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        },
        options,
      )
    },
  }
}

/** Build the web `comm` envelope shared by every musicu.fcg request. */
export function buildComm(credential: QQMusicCredential | null, overrides?: Json): Json {
  const gTk = credential?.musickey ? hash33(credential.musickey, 5381) : 5381
  const comm: Json = {
    ct: 24,
    cv: 4747474,
    platform: 'yqq.json',
    chid: '0',
    format: 'json',
    inCharset: 'utf-8',
    outCharset: 'utf-8',
    notice: 0,
    needNewCode: 1,
    g_tk: gTk,
    'g_tk_new_20200303': gTk,
  }
  if (credential?.uin) comm.uin = credential.uin
  return overrides ? {...comm, ...overrides} : comm
}

export interface CgiCall {
  module: string
  method: string
  param?: unknown
}

/** Thrown when the upstream CGI envelope reports an error code. */
export class QQMusicApiError extends Error {
  readonly code: number

  constructor(code: number, message: string) {
    super(`QQ Music API error ${code}: ${message}`)
    this.name = 'QQMusicApiError'
    this.code = code
  }
}

export interface MusicuAgentOptions extends HttpAgentOptions {
  credential?: QQMusicCredential | null
  /** Extra keys merged into the `comm` envelope (e.g. tmeLoginType). */
  commOverride?: Json
}

/**
 * Execute one or more module calls against musicu.fcg and unwrap the
 * `req_N` envelopes. Returns the array of `data` payloads in call order.
 */
export async function musicuRequest(
  calls: CgiCall[],
  options: MusicuAgentOptions & {cookieJar?: CookieJar} = {},
): Promise<unknown[]> {
  const jar = options.cookieJar ?? new CookieJar()
  const body: Json = {comm: buildComm(options.credential ?? null, options.commOverride)}
  calls.forEach((call, index) => {
    body[`req_${index}`] = {
      module: call.module,
      method: call.method,
      param: call.param ?? {},
    }
  })

  const timeoutMs = options.timeoutMs ?? 15000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await (options.fetchImpl ?? fetch)(MUSICU_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Referer: 'https://y.qq.com/',
        Origin: 'https://y.qq.com',
        'User-Agent': DEFAULT_USER_AGENT,
        Cookie: credentialToCookieHeader(options.credential ?? null),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    jar.capture(response)
    if (!response.ok) {
      throw new QQMusicApiError(response.status, `musicu.fcg HTTP ${response.status}`)
    }
    const payload = asObject(await response.json())
    return calls.map((_, index) => {
      const entry = asObject(payload[`req_${index}`])
      const code = asNumber(entry.code) ?? -1
      if (code !== 0) {
        const data = asObject(entry.data)
        const detail = [entry.message, data.errMsg, data.errtip, data.errTip2]
          .map((value) => asString(value)?.trim() ?? '')
          .find((value) => value.length > 0)
        throw new QQMusicApiError(code, detail || 'request failed')
      }
      return entry.data
    })
  } finally {
    clearTimeout(timer)
  }
}

/** Convenience wrapper for a single module call. */
export async function musicuCall(
  call: CgiCall,
  options: MusicuAgentOptions & {cookieJar?: CookieJar} = {},
): Promise<unknown> {
  const [data] = await musicuRequest([call], options)
  return data
}
