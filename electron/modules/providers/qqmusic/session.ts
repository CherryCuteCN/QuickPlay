import { QQMusicQrLogin } from '@quickplay/providers'
import type { QQMusicPollResult, QQMusicQrImage } from './contract.js'
import { cleanNickname, nicknameFor, writeSaved } from './store.js'

let qrLogin: QQMusicQrLogin | null = null
let qrGeneration = 0

export async function startLogin(): Promise<QQMusicQrImage> {
  qrGeneration += 1
  const generation = qrGeneration
  qrLogin?.close()
  const login = new QQMusicQrLogin()
  qrLogin = login
  try {
    const qr = await login.getQrCode()
    if (qrGeneration !== generation || qrLogin !== login) {
      login.close()
      throw new Error('QQ Music login was cancelled')
    }
    return { imageBase64: qr.imageBase64, mimeType: qr.mimeType }
  }
  catch (error) {
    login.close()
    if (qrLogin === login)
      qrLogin = null
    throw error
  }
}

export async function pollLogin(): Promise<QQMusicPollResult> {
  const login = qrLogin
  const generation = qrGeneration
  if (!login)
    return { event: 'expired', nickname: null }

  const result = await login.check()
  if (qrGeneration !== generation || qrLogin !== login)
    return { event: 'expired', nickname: null }

  // The QR answer often carries no nickname, so the profile is asked once here.
  // A just-signed-in login has no stored name yet, which is what makes this safe
  // to route through `nicknameFor` (its TTL branch simply falls through).
  const nickname = result.event === 'done' && result.credential
    ? await nicknameFor({ credential: result.credential, nickname: cleanNickname(result.nickname) })
    : cleanNickname(result.nickname)
  if (result.event === 'done' && result.credential) {
    writeSaved(result.credential, nickname)
    login.close()
    if (qrLogin === login)
      qrLogin = null
    return { event: 'done', nickname }
  }
  return { event: result.event, nickname }
}

export function cancelLogin(): void {
  qrGeneration += 1
  qrLogin?.close()
  qrLogin = null
}
