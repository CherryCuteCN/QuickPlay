/**
 * Request context shared by endpoint modules: credential, timeout, and fetch.
 */

import type {QQMusicCredential} from '../credential'
import type {Json} from '../util'
import {createHttpAgent, type HttpAgent} from './agent'
import {CookieJar} from './cookie'
import {musicuCall, type CgiCall} from './musicu'

export interface QQRequestContext {
  credential: QQMusicCredential | null
  timeoutMs: number
  fetchImpl?: typeof fetch
}

/** fcgi agent bound to this context. Each call gets a fresh cookie jar. */
export function fcgiAgent(ctx: QQRequestContext): HttpAgent {
  return createHttpAgent(new CookieJar(), {fetchImpl: ctx.fetchImpl, timeoutMs: ctx.timeoutMs})
}

/** Single musicu.fcg module call using the context credential. */
export async function cgi(ctx: QQRequestContext, call: CgiCall, commOverride?: Json): Promise<unknown> {
  return musicuCall(call, {
    credential: ctx.credential,
    commOverride,
    timeoutMs: ctx.timeoutMs,
    fetchImpl: ctx.fetchImpl,
  })
}
