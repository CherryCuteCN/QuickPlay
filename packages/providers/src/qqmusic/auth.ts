/**
 * QQ QR code login flow.
 *
 * The flow talks directly to QQ's identity endpoints (ptlogin2) and then
 * exchanges the OAuth code for a QQ Music session through
 * `QQConnectLogin.LoginServer.QQLogin`. It mirrors the reference
 * implementation used by the community qq-music libraries:
 *
 * 1. GET ssl.ptlogin2.qq.com/ptqrshow           -> QR image + `qrsig` cookie
 * 2. poll ssl.ptlogin2.qq.com/ptqrlogin          -> ptuiCB status codes
 *    (66 waiting, 67 scanned, 65 expired, 68 refused, 0 done)
 * 3. GET ssl.ptlogin2.graph.qq.com/check_sig     -> `p_skey` cookie
 * 4. POST graph.qq.com/oauth2.0/authorize        -> OAuth `code` in Location
 * 5. musicu.fcg QQConnectLogin.LoginServer/QQLogin -> QQ Music credential
 */

import { CookieJar, createHttpAgent, musicuCall, QQMusicApiError } from './http'
import type { QQMusicCredential } from './credential'
import { asObject, asString, bytesToBase64, hash33 } from './utils'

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

const QR_SHOW_URL = 'https://ssl.ptlogin2.qq.com/ptqrshow'
const QR_LOGIN_URL = 'https://ssl.ptlogin2.qq.com/ptqrlogin'
const CHECK_SIG_URL = 'https://ssl.ptlogin2.graph.qq.com/check_sig'
const OAUTH_AUTHORIZE_URL = 'https://graph.qq.com/oauth2.0/authorize'
const PTLOGIN_REFERER = 'https://xui.ptlogin2.qq.com/'

/** ptuiCB status code -> login event. */
function mapStatusCode(code: number): QQMusicQrEvent {
  switch (code) {
    case 0:
      return 'done'
    case 67:
      return 'scanned'
    case 65:
      return 'expired'
    case 68:
      return 'refused'
    default:
      return 'waiting'
  }
}

export class QQMusicQrLogin {
  private readonly jar = new CookieJar()
  private readonly http
  private readonly timeoutMs: number
  private qrsig: string | null = null

  constructor(options: {timeoutMs?: number; fetchImpl?: typeof fetch} = {}) {
    this.http = createHttpAgent(this.jar, {fetchImpl: options.fetchImpl})
    this.timeoutMs = options.timeoutMs ?? 15000
  }

  /** Fetch a fresh QR code; discards any previous session. */
  async getQrCode(): Promise<QQMusicQrCode> {
    this.jar.clear()
    this.qrsig = null
    const response = await this.http.get(
      QR_SHOW_URL,
      {
        appid: 716027609,
        e: 2,
        l: 'M',
        s: 3,
        d: 72,
        v: 4,
        t: Math.random(),
        daid: 383,
        pt_3rd_aid: 100497308,
      },
      {headers: {Referer: PTLOGIN_REFERER}, timeoutMs: this.timeoutMs},
    )
    if (!response.ok) {
      throw new QQMusicApiError(response.status, `ptqrshow HTTP ${response.status}`)
    }
    const qrsig = this.jar.get('qrsig')
    if (!qrsig) {
      throw new QQMusicApiError(-1, 'ptqrshow did not return a qrsig cookie')
    }
    this.qrsig = qrsig
    const bytes = new Uint8Array(await response.arrayBuffer())
    return {imageBase64: bytesToBase64(bytes), mimeType: 'image/png'}
  }

  /** Poll the QR status once. Must be called after `getQrCode`. */
  async check(): Promise<QQMusicQrResult> {
    if (!this.qrsig) {
      throw new QQMusicApiError(-1, 'QR code has not been requested yet; call getQrCode() first')
    }
    const response = await this.http.get(
      QR_LOGIN_URL,
      {
        u1: 'https://graph.qq.com/oauth2.0/login_jump',
        ptqrtoken: hash33(this.qrsig),
        ptredirect: 0,
        h: 1,
        t: 1,
        g: 1,
        from_ui: 1,
        ptlang: 2052,
        action: `0-0-${Date.now()}`,
        js_ver: 20102616,
        js_type: 1,
        pt_uistyle: 40,
        aid: 716027609,
        daid: 383,
        pt_3rd_aid: 100497308,
        has_onekey: 1,
      },
      {headers: {Referer: PTLOGIN_REFERER}, timeoutMs: this.timeoutMs},
    )
    if (!response.ok) {
      throw new QQMusicApiError(response.status, `ptqrlogin HTTP ${response.status}`)
    }
    const text = await response.text()
    const statusMatch = /ptuiCB\((.+?)\)/.exec(text)
    if (!statusMatch) {
      throw new QQMusicApiError(-1, 'ptqrlogin response could not be parsed')
    }
    const args = [...statusMatch[1].matchAll(/'((?:\\.|[^'])*)'/g)].map((match) => match[1])
    const code = Number.parseInt(args[0] ?? '', 10)
    if (!Number.isFinite(code)) {
      throw new QQMusicApiError(-1, 'ptqrlogin returned an invalid status code')
    }
    const event = mapStatusCode(code)
    const result: QQMusicQrResult = {event}
    if (args[4]) result.nickname = args[4]
    if (event !== 'done') return result

    const redirectUrl = args[2] ?? ''
    result.credential = await this.authorizeWithSigx(redirectUrl)
    return result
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

  /** Complete the authorization chain using the ptsigx redirect URL. */
  private async authorizeWithSigx(redirectUrl: string): Promise<QQMusicCredential> {
    const ptsigx = /(?:\?|&)ptsigx=([^&]+)/.exec(redirectUrl)?.[1]
    const uin = /(?:\?|&)uin=([^&]+)/.exec(redirectUrl)?.[1]
    if (!ptsigx || !uin) {
      throw new QQMusicApiError(-1, 'ptqrlogin response is missing ptsigx/uin')
    }

    // Exchange the one-time signature for the ptlogin session cookies (p_skey).
    const checkSigResponse = await this.http.get(
      CHECK_SIG_URL,
      {
        uin,
        pttype: 1,
        service: 'ptqrlogin',
        nodirect: 0,
        ptsigx,
        s_url: 'https://graph.qq.com/oauth2.0/login_jump',
        ptlang: 2052,
        ptredirect: 100,
        aid: 716027609,
        daid: 383,
        j_later: 0,
        low_login_hour: 0,
        regmaster: 0,
        pt_login_type: 3,
        pt_aid: 0,
        pt_aaid: 16,
        pt_light: 0,
        pt_3rd_aid: 100497308,
      },
      {headers: {Referer: PTLOGIN_REFERER}, redirect: 'manual', timeoutMs: this.timeoutMs},
    )
    await checkSigResponse.arrayBuffer().catch(() => null)
    const pSkey = this.jar.get('p_skey')
    if (!pSkey) {
      throw new QQMusicApiError(-1, 'check_sig did not return a p_skey cookie')
    }

    // Ask QQ Connect for an OAuth code scoped to QQ Music (appid 100497308).
    const authorizeResponse = await this.http.postForm(
      OAUTH_AUTHORIZE_URL,
      {
        response_type: 'code',
        client_id: 100497308,
        redirect_uri: 'https://y.qq.com/portal/wx_redirect.html?login_type=1&surl=https://y.qq.com/',
        scope: 'get_user_info,get_app_friends',
        state: 'state',
        switch: '',
        from_ptlogin: 1,
        src: 1,
        update_auth: 1,
        openapi: '1010_1030',
        g_tk: hash33(pSkey, 5381),
        auth_time: Date.now(),
        ui: crypto.randomUUID(),
      },
      {redirect: 'manual', timeoutMs: this.timeoutMs},
    )
    const location = authorizeResponse.headers.get('Location') ?? ''
    const code = /(?:\?|&)code=([^&]+)/.exec(location)?.[1]
    if (!code) {
      throw new QQMusicApiError(-1, 'oauth authorize response is missing the code parameter')
    }

    // Exchange the OAuth code for the QQ Music session credential.
    const data = asObject(
      await musicuCall(
        {module: 'QQConnectLogin.LoginServer', method: 'QQLogin', param: {code}},
        {commOverride: {tmeLoginType: 2}, timeoutMs: this.timeoutMs},
      ),
    )
    const dataCode = typeof data.code === 'number' ? data.code : -1
    if (dataCode !== 0) {
      throw new QQMusicApiError(dataCode, 'QQLogin failed')
    }
    const musicid = asString(data.musicid)
    const musickey = asString(data.musickey)
    if (!musicid || !musickey) {
      throw new QQMusicApiError(dataCode, 'QQLogin response is missing musicid/musickey')
    }
    const credential: QQMusicCredential = {
      uin: musicid,
      musickey,
      loginType: 2,
      createdAt: Date.now(),
    }
    if (typeof data.openid === 'string') credential.openid = data.openid
    if (typeof data.unionid === 'string') credential.unionid = data.unionid
    if (typeof data.refresh_key === 'string') credential.refreshKey = data.refresh_key
    if (typeof data.access_token === 'string') credential.accessToken = data.access_token
    if (typeof data.expired_in === 'number') credential.expiredIn = data.expired_in
    return credential
  }
}
