/**
 * Login credential model + cookie helpers.
 *
 * The QQ Music web session is carried by a handful of cookies; the important
 * ones are `uin`/`qqmusic_uin` (account id) and `qm_keyst`/`qqmusic_key`
 * (session key). The provider keeps the credential as a plain object so the
 * host application can persist it anywhere (file storage, localStorage, ...).
 */

import type { Json } from './utils'

export interface QQMusicCredential {
  /** Numeric account id (`uin`), kept as string to avoid precision loss. */
  uin: string
  /** Session key from upstream `musickey` (cookie name `qm_keyst`). */
  musickey: string
  /** QQ Connect openid, present for QR QQ logins. */
  openid?: string
  unionid?: string
  /** Refresh token used by `music.login.LoginServer.Login`. */
  refreshKey?: string
  /** Access token, present for some login types. */
  accessToken?: string
  /** Access token expiry (seconds), when provided upstream. */
  expiredIn?: number
  /** Upstream login type (2 = QQ connect QR login, 1 = WeChat, 6 = mobile). */
  loginType?: number
  createdAt?: number
}

/** Build the Cookie header value for an authenticated upstream request. */
export function credentialToCookieHeader(credential: QQMusicCredential | null): string {
  const parts: string[] = []
  if (credential) {
    if (credential.uin) {
      parts.push(`uin=${credential.uin}`)
      parts.push(`qqmusic_uin=${credential.uin}`)
    }
    if (credential.musickey) {
      parts.push(`qm_keyst=${credential.musickey}`)
      parts.push(`qqmusic_key=${credential.musickey}`)
    }
    if (credential.loginType) parts.push(`tmeLoginType=${credential.loginType}`)
  }
  return parts.join('; ')
}

/** Serialize a credential into a JSON-safe object (for persistence). */
export function serializeCredential(credential: QQMusicCredential): Json {
  return {...credential} as Json
}

/** Revive a persisted credential; returns null when required fields are missing. */
export function deserializeCredential(value: unknown): QQMusicCredential | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Json
  const uin = typeof record.uin === 'string' || typeof record.uin === 'number' ? String(record.uin) : null
  const musickey = typeof record.musickey === 'string' ? record.musickey : null
  if (!uin || !musickey) return null
  const credential: QQMusicCredential = {uin, musickey}
  if (typeof record.openid === 'string') credential.openid = record.openid
  if (typeof record.unionid === 'string') credential.unionid = record.unionid
  if (typeof record.refreshKey === 'string') credential.refreshKey = record.refreshKey
  if (typeof record.accessToken === 'string') credential.accessToken = record.accessToken
  if (typeof record.expiredIn === 'number') credential.expiredIn = record.expiredIn
  if (typeof record.loginType === 'number') credential.loginType = record.loginType
  if (typeof record.createdAt === 'number') credential.createdAt = record.createdAt
  return credential
}
