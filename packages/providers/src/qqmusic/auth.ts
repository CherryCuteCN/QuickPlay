/**
 * QQ Music app QR login.
 *
 * The code is created for the QQ Music app (not the QQ messenger ptlogin
 * page). Status is pushed over MQTT, then exchanged for a session:
 *
 * 1. POST music.login.LoginServer.CreateQRCode as the PC client
 *    (ct 19 / cv 2201) -> PNG + qrcodeID. Other client types scan as a
 *    plain link and never open the in-app login confirm.
 * 2. MQTT subscribe management.qrcode_login/{qrcodeID}
 *    scanned / canceled / timeout / cookies
 * 3. POST music.login.LoginServer.Login (tmeLoginType 6) with the
 *    qqmusic_uin / qqmusic_key cookies from the push
 */

import { credentialToCookieHeader, type QQMusicCredential } from './credential'
import { CookieJar, createHttpAgent, musicuCall, QQMusicApiError } from './http'
import { openQrMqtt, type QrMqttSession } from './mqtt'
import { asNumber, asObject, asString, decodeBase64Utf8, hash33, type Json } from './utils'

export type QQMusicQrEvent = 'waiting' | 'scanned' | 'done' | 'expired' | 'refused'

export interface QQMusicQrCode {
  /** QR image bytes encoded as base64 (PNG). */
  imageBase64: string
  mimeType: 'image/png'
}

export interface QQMusicQrResult {
  event: QQMusicQrEvent
  /** Nickname reported by the status response, when present. */
  nickname?: string
  credential?: QQMusicCredential
}

export interface QrLoginWaitOptions {
  /** Called for every state change while polling. */
  onEvent?: (result: QQMusicQrResult) => void
  /** Delay between polls in ms (default 1500). */
  pollIntervalMs?: number
  /** Total wait budget in ms (default 180000). */
  timeoutMs?: number
}

interface LoginOptions {
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

function cookieValue(cookies: Json, name: string): string | null {
  return asString(asObject(cookies[name]).value)
}

/** QQ Music often stores the display name as base64 UTF-8. */
function displayName(value: unknown): string | undefined {
  const text = asString(value)?.trim()
  if (!text) return undefined
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(text) && text.length % 4 === 0) {
    const decoded = decodeBase64Utf8(text)?.replace(/\u0000/g, '').trim()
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

function pickNick(record: Json): string | undefined {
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

function nicknameFrom(payload: Json): string | undefined {
  const direct = pickNick(payload)
  if (direct) return direct
  const cookies = asObject(payload.cookies)
  for (const key of ['nick', 'nickname', 'qm_nick', 'qqmusic_nick']) {
    const name = displayName(cookieValue(cookies, key))
    if (name) return name
  }
  return undefined
}

/**
 * Read the account display name for a saved session. Login's own payload
 * often leaves `nick` empty; the profile call is what actually carries it.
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
    const http = createHttpAgent(new CookieJar(), {fetchImpl: options.fetchImpl, timeoutMs})
    const response = await http.get(
      'https://c6.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg',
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
    if (!response.ok) return undefined
    const payload = asObject(await response.json())
    return pickNick(asObject(payload.data)) ?? pickNick(payload)
  } catch {
    return undefined
  }
}

/** QQ sometimes prefixes the account id cookie with `o`. */
function accountId(uin: string): string {
  if (uin.startsWith('o') && /^\d+$/.test(uin.slice(1))) return uin.slice(1)
  return uin
}

function musicidParam(uin: string): number | string {
  if (/^\d+$/.test(uin) && Number.isSafeInteger(Number(uin))) return Number(uin)
  return uin
}

function credentialFromLogin(data: Json, uin: string): QQMusicCredential {
  const nested = asObject(data.data)
  const source = asString(data.musickey) ? data : nested
  const musicid = asString(source.musicid) ?? asString(source.str_musicid) ?? uin
  const musickey = asString(source.musickey)
  if (!musickey) throw new QQMusicApiError(-1, 'Login response is missing musickey')
  const credential: QQMusicCredential = {
    uin: musicid,
    musickey,
    loginType: asNumber(source.loginType) ?? 6,
    createdAt: Date.now(),
  }
  const openid = asString(source.openid)
  const unionid = asString(source.unionid)
  const refreshKey = asString(source.refresh_key)
  const accessToken = asString(source.access_token)
  const expiredIn = asNumber(source.keyExpiresIn) ?? asNumber(source.expired_in)
  if (openid) credential.openid = openid
  if (unionid) credential.unionid = unionid
  if (refreshKey) credential.refreshKey = refreshKey
  if (accessToken) credential.accessToken = accessToken
  if (expiredIn !== null) credential.expiredIn = expiredIn
  return credential
}

function pngBase64(qrcode: string): string {
  const comma = qrcode.indexOf(',')
  return comma >= 0 ? qrcode.slice(comma + 1) : qrcode
}

export class QQMusicQrLogin {
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch | undefined
  private generation = 0
  private qrcodeId: string | null = null
  private session: QrMqttSession | null = null
  private latest: QQMusicQrResult = {event: 'waiting'}
  private failure: Error | null = null
  private expiresAt = 0
  private loginTask: Promise<void> | null = null

  constructor(options: LoginOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 15000
    this.fetchImpl = options.fetchImpl
  }

  /** Stop the QR channel. Safe to call more than once. */
  close(): void {
    this.generation += 1
    this.stopSocket()
  }

  /** Fetch a fresh QQ Music QR code and start watching it. */
  async getQrCode(): Promise<QQMusicQrCode> {
    this.close()
    const generation = this.generation
    this.failure = null
    this.latest = {event: 'waiting'}
    this.loginTask = null
    this.qrcodeId = null

    const data = asObject(
      await musicuCall(
        {
          module: 'music.login.LoginServer',
          method: 'CreateQRCode',
          param: {tmeAppID: 'qqmusic', ct: 19, cv: 2201},
        },
        {
          commOverride: {ct: 19, cv: 2201},
          timeoutMs: this.timeoutMs,
          fetchImpl: this.fetchImpl,
        },
      ),
    )
    if (generation !== this.generation) throw new QQMusicApiError(-1, 'QQ Music login was cancelled')

    const qrcode = asString(data.qrcode)
    const qrcodeId = asString(data.qrcodeID)
    if (!qrcode || !qrcodeId) throw new QQMusicApiError(-1, 'CreateQRCode did not return a QR code')

    this.qrcodeId = qrcodeId
    const expiresIn = asNumber(data.expiresIn) ?? 900
    this.expiresAt = Date.now() + expiresIn * 1000
    this.session = openQrMqtt(qrcodeId, {
      onPush: (push) => {
        if (generation !== this.generation) return
        this.handlePush(push.type, asObject(push.payload))
      },
      onError: (error) => {
        if (generation !== this.generation || this.failure) return
        this.failure = error
      },
      onClose: () => {
        if (generation !== this.generation || this.failure) return
        const event = this.latest.event
        if (event === 'done' || event === 'expired' || event === 'refused' || this.loginTask) return
        this.failure = new QQMusicApiError(-1, 'QQ Music QR channel closed')
      },
    })
    return {imageBase64: pngBase64(qrcode), mimeType: 'image/png'}
  }

  /**
   * Read the latest QR status. The channel pushes updates; this does not
   * send another request. Must be called after `getQrCode`.
   */
  async check(): Promise<QQMusicQrResult> {
    if (!this.qrcodeId) {
      throw new QQMusicApiError(-1, 'QR code has not been requested yet; call getQrCode() first')
    }
    if (this.failure) throw this.failure
    if (
      (this.latest.event === 'waiting' || this.latest.event === 'scanned') &&
      this.expiresAt > 0 &&
      Date.now() > this.expiresAt
    ) {
      this.latest = {event: 'expired'}
      this.stopSocket()
    }
    return this.latest
  }

  /**
   * Poll until the login finishes (or expires) and return the credential.
   * The QR code must have been requested beforehand.
   */
  async waitForLogin(options: QrLoginWaitOptions = {}): Promise<QQMusicCredential> {
    const pollInterval = options.pollIntervalMs ?? 1500
    const deadline = Date.now() + (options.timeoutMs ?? 180000)
    let lastEvent: QQMusicQrEvent | null = null
    while (Date.now() < deadline) {
      const result = await this.check()
      if (result.event !== lastEvent) {
        lastEvent = result.event
        options.onEvent?.(result)
      }
      if (result.event === 'done' && result.credential) return result.credential
      if (result.event === 'refused') throw new QQMusicApiError(-1, 'login refused by the user')
      if (result.event === 'expired') throw new QQMusicApiError(-1, 'QR code expired, request a new one')
      await new Promise((resolve) => setTimeout(resolve, pollInterval))
    }
    throw new QQMusicApiError(-1, 'QR login timed out')
  }

  private stopSocket(): void {
    this.session?.close()
    this.session = null
  }

  private handlePush(type: string, payload: Json): void {
    if (type === 'scanned') {
      if (this.latest.event === 'waiting') {
        const nickname = nicknameFrom(payload)
        this.latest = nickname ? {event: 'scanned', nickname} : {event: 'scanned'}
      }
      return
    }
    if (type === 'canceled') {
      this.latest = {event: 'refused'}
      this.stopSocket()
      return
    }
    if (type === 'timeout') {
      this.latest = {event: 'expired'}
      this.stopSocket()
      return
    }
    if (type === 'loginFailed') {
      this.failure = new QQMusicApiError(-1, 'QQ Music login failed')
      this.stopSocket()
      return
    }
    if (type === 'cookies' && !this.loginTask) {
      this.loginTask = this.exchange(payload)
    }
  }

  private async exchange(payload: Json): Promise<void> {
    const generation = this.generation
    try {
      const signedIn = await this.loginWithCookies(payload)
      if (generation !== this.generation) return
      const nickname = signedIn.nickname ?? nicknameFrom(payload)
      this.latest = nickname
        ? {event: 'done', credential: signedIn.credential, nickname}
        : {event: 'done', credential: signedIn.credential}
      this.stopSocket()
    } catch (error) {
      if (generation !== this.generation) return
      this.failure = error instanceof Error ? error : new QQMusicApiError(-1, 'QQ Music login failed')
      this.stopSocket()
    }
  }

  private async loginWithCookies(payload: Json): Promise<{credential: QQMusicCredential; nickname?: string}> {
    const cookies = asObject(payload.cookies)
    const rawUin = cookieValue(cookies, 'qqmusic_uin')
    const token = cookieValue(cookies, 'qqmusic_key')
    if (!rawUin || !token || !this.qrcodeId) {
      throw new QQMusicApiError(-1, 'QQ Music login is missing account cookies')
    }
    const uin = accountId(rawUin)
    // The ticket was issued for the PC client (ct 19). g_tk has to be hashed
    // from that same ticket, otherwise Login answers 1000 and the session
    // never lands.
    const data = asObject(
      await musicuCall(
        {
          module: 'music.login.LoginServer',
          method: 'Login',
          param: {musicid: musicidParam(uin), qrCodeID: this.qrcodeId, token},
        },
        {
          credential: {uin, musickey: token, loginType: 6},
          commOverride: {ct: 19, cv: 2201, tmeLoginType: 6},
          timeoutMs: this.timeoutMs,
          fetchImpl: this.fetchImpl,
        },
      ),
    )
    const credential = credentialFromLogin(data, uin)
    const nickname = pickNick(data) ?? nicknameFrom(payload) ?? await fetchQQMusicNickname(credential, {
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
    })
    return {credential, nickname}
  }
}
