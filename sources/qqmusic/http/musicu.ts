/**
 * POST helper for `u.y.qq.com/cgi-bin/musicu.fcg`.
 *
 * The web `comm` envelope is enough here; the web platform does not require
 * a zzc signature.
 */

import {credentialToCookieHeader, type QQMusicCredential} from '../credential'
import {asNumber, asObject, asString, DEFAULT_USER_AGENT, hash33, type Json} from '../util'
import type {HttpAgentOptions} from './agent'
import {CookieJar} from './cookie'
import {QQMusicApiError} from './error'

export const MUSICU_URL = 'https://u.y.qq.com/cgi-bin/musicu.fcg'

export interface CgiCall {
  module: string
  method: string
  param?: unknown
}

export interface MusicuAgentOptions extends HttpAgentOptions {
  credential?: QQMusicCredential | null
  /** Extra keys merged into the `comm` envelope (e.g. tmeLoginType). */
  commOverride?: Json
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
    if (!response.ok)
      throw new QQMusicApiError(response.status, `musicu.fcg HTTP ${response.status}`)
    // Read as text first: a gateway error can answer 200 with an empty body,
    // and `response.json()` would surface that as a bare SyntaxError pointing
    // at the JSON parser rather than at the upstream gateway.
    const text = await response.text()
    let payload: Json
    try {
      payload = asObject(JSON.parse(text))
    }
    catch {
      throw new QQMusicApiError(-1, `musicu.fcg returned a non-JSON body (${text.length} bytes)`)
    }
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

/** Batch variant of `musicuRequest` exposed for advanced callers. */
export async function batchMusicuCalls(
  calls: CgiCall[],
  options: {credential?: QQMusicCredential | null} = {},
) {
  return musicuRequest(calls, {credential: options.credential ?? null})
}
