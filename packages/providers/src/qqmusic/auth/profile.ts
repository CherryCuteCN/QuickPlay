/**
 * Account display name and the profile homepage used to read it.
 *
 * Login's own payload often leaves `nick` empty; the profile call is what
 * actually carries it. QQ Music often stores the display name as base64 UTF-8.
 */

import {credentialToCookieHeader, type QQMusicCredential} from '../credential'
import {CookieJar, createHttpAgent, musicuCall} from '../http'
import {asObject, asString, decodeBase64Utf8, hash33, type Json} from '../util'
import type {LoginOptions} from './options'

const PROFILE_URL = 'https://c6.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg'

export function cookieValue(cookies: Json, name: string): string | null {
  return asString(asObject(cookies[name]).value)
}

function displayName(value: unknown): string | undefined {
  const text = asString(value)?.trim()
  if (!text) return undefined
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(text) && text.length % 4 === 0) {
    const decoded = decodeBase64Utf8(text)?.replaceAll('\0', '').trim()
    if (
      decoded &&
      !decoded.includes('\uFFFD') &&
      /^[\p{L}\p{N}\p{P}\p{Zs}\p{M}\p{Extended_Pictographic}]+$/u.test(decoded)
    ) {
      return decoded.slice(0, 64)
    }
  }
  return text.slice(0, 64)
}

export function pickNick(record: Json): string | undefined {
  const info = asObject(record.info)
  const user = asObject(record.user)
  const creator = asObject(record.creator)
  const candidates = [
    record.nick,
    record.nickname,
    record.nickName,
    info.nick,
    info.nickname,
    user.nick,
    user.nickname,
    creator.nick,
  ]
  for (const candidate of candidates) {
    const name = displayName(candidate)
    if (name) return name
  }
  return undefined
}

export function nicknameFrom(payload: Json): string | undefined {
  const direct = pickNick(payload)
  if (direct) return direct
  const cookies = asObject(payload.cookies)
  for (const key of ['nick', 'nickname', 'qm_nick', 'qqmusic_nick']) {
    const name = displayName(cookieValue(cookies, key))
    if (name) return name
  }
  return undefined
}

/** Profile homepage payload, or null when the response is not OK. */
export async function fetchProfileHomepage(
  credential: QQMusicCredential,
  options: LoginOptions = {},
): Promise<Json | null> {
  const timeoutMs = options.timeoutMs ?? 15000
  const http = createHttpAgent(new CookieJar(), {fetchImpl: options.fetchImpl, timeoutMs})
  const response = await http.get(
    PROFILE_URL,
    {
      g_tk: hash33(credential.musickey, 5381),
      format: 'json',
      inCharset: 'utf-8',
      outCharset: 'utf-8',
      notice: 0,
      cid: 205360838,
      needNewCode: 0,
      loginUin: credential.uin,
      hostUin: 0,
      userid: credential.uin,
      reqfrom: 1,
    },
    {cookie: credentialToCookieHeader(credential), headers: {Referer: 'https://y.qq.com/'}},
  )
  if (!response.ok) return null
  return asObject(await response.json())
}

/**
 * Read the account display name for a saved session.
 */
export async function fetchQQMusicNickname(
  credential: QQMusicCredential,
  options: LoginOptions = {},
): Promise<string | undefined> {
  const timeoutMs = options.timeoutMs ?? 15000
  try {
    const data = asObject(
      await musicuCall(
        {module: 'music.UserInfo.userInfoServer', method: 'GetLoginUserInfo', param: {}},
        {
          credential,
          commOverride: {tmeLoginType: credential.loginType ?? 6},
          timeoutMs,
          fetchImpl: options.fetchImpl,
        },
      ),
    )
    const nick = pickNick(data)
    if (nick) return nick
  } catch {
    // The profile page is the fallback.
  }

  try {
    const payload = await fetchProfileHomepage(credential, {timeoutMs, fetchImpl: options.fetchImpl})
    if (!payload) return undefined
    return pickNick(asObject(payload.data)) ?? pickNick(payload)
  } catch {
    return undefined
  }
}
