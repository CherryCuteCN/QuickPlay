/**
 * Saved-session checks. QR login lives in `./qr`.
 */

import type {QQMusicCredential} from '../credential'
import {cgi, QQMusicApiError, type QQRequestContext} from '../http'
import {asNumber, asObject, asString, type Json} from '../util'
import {fetchProfileHomepage} from './profile'

/** Check whether the current credential is still accepted upstream. */
export async function checkCredential(ctx: QQRequestContext): Promise<boolean> {
  const credential = ctx.credential
  if (!credential?.uin || !credential.musickey) return false
  const payload = await fetchProfileHomepage(credential, {timeoutMs: ctx.timeoutMs, fetchImpl: ctx.fetchImpl})
  if (!payload) return false
  return (asNumber(payload.code) ?? -1) === 0
}

/**
 * Best-effort credential refresh through `music.login.LoginServer.Login`.
 * Throws when the upstream rejects the refresh (caller should re-login).
 */
export async function refreshCredential(ctx: QQRequestContext): Promise<QQMusicCredential> {
  const credential = ctx.credential
  if (!credential?.uin || !credential.musickey) {
    throw new QQMusicApiError(-1, 'no credential to refresh; log in first')
  }
  const param: Json = {
    musicid: credential.uin,
    musickey: credential.musickey,
    loginMode: 2,
  }
  if (credential.openid) param.openid = credential.openid
  if (credential.unionid) param.unionid = credential.unionid
  if (credential.refreshKey) param.refresh_key = credential.refreshKey
  if (credential.accessToken) {
    param.access_token = credential.accessToken
    param.refresh_token = credential.refreshKey ?? ''
    param.expired_in = credential.expiredIn ?? 0
  }
  const data = asObject(
    await cgi(
      ctx,
      {module: 'music.login.LoginServer', method: 'Login', param},
      {tmeLoginType: credential.loginType ?? 2},
    ),
  )
  const code = asNumber(data.code) ?? -1
  if (code !== 0) throw new QQMusicApiError(code, 'credential refresh failed')
  const musickey = asString(data.musickey) ?? credential.musickey
  return {...credential, musickey, createdAt: Date.now()}
}
