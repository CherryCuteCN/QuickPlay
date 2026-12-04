/**
 * Plain GET / form POST helper used by the legacy fcgi endpoints.
 */

import {DEFAULT_USER_AGENT, type Json} from '../util'
import {CookieJar} from './cookie'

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
