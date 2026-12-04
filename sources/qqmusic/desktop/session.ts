import { QQMusicQrLogin } from '../auth'
import type { ProviderPollResult, ProviderQrImage } from '../../../packages/providers/src/desktop/contract'
import { cleanNickname, type createQQMusicStore } from './store'

export function createQQMusicSession(store: ReturnType<typeof createQQMusicStore>) {
  let qrLogin: QQMusicQrLogin | null = null
  let qrGeneration = 0

  async function startLogin(): Promise<ProviderQrImage> {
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

  async function pollLogin(): Promise<ProviderPollResult> {
    const login = qrLogin
    const generation = qrGeneration
    if (!login)
      return { event: 'expired', nickname: null }

    const result = await login.check()
    if (qrGeneration !== generation || qrLogin !== login)
      return { event: 'expired', nickname: null }

    // Ask the profile once when the QR answer carries no nickname.
    const providedNickname = cleanNickname(result.nickname)
    const nickname = result.event === 'done' && result.credential
      ? providedNickname ?? await store.lookupNickname(result.credential)
      : providedNickname
    if (qrGeneration !== generation || qrLogin !== login)
      return { event: 'expired', nickname: null }
    if (result.event === 'done' && result.credential) {
      store.writeSaved(result.credential, nickname)
      login.close()
      if (qrLogin === login)
        qrLogin = null
      return { event: 'done', nickname }
    }
    return { event: result.event, nickname }
  }

  function cancelLogin(): void {
    qrGeneration += 1
    qrLogin?.close()
    qrLogin = null
  }

  return { startLogin, pollLogin, cancelLogin }
}
