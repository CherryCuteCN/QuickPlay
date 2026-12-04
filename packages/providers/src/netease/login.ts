import { createCipheriv, createHash, randomBytes, randomInt } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { count, text } from './catalog'
import { NeteaseApiError, ORIGIN, postForm, record } from './http'

const DESKTOP_ORIGIN = 'https://interfacepc.music.163.com'
const DESKTOP_QR_TYPE = 3
const VERIFICATION_REQUIRED = 8821
const DEVICE_ID = randomBytes(26).toString('hex').toUpperCase()
const SESSION_COOKIE_NAMES = new Set(['MUSIC_U', '__csrf', 'MUSIC_A', 'NMTID'])

function updateCookies(cookies: Map<string, string>, incoming: string[]) {
  for (const cookie of incoming) {
    const [, name = '', value = ''] = /^([A-Za-z_]+)=([\x21-\x3a\x3c-\x7e]*)$/.exec(cookie.trim()) ?? []
    if (!SESSION_COOKIE_NAMES.has(name))
      continue
    if (value)
      cookies.set(name, value)
    else
      cookies.delete(name)
  }
}

function cookieHeader(cookies: Iterable<[string, string]>): string {
  return Array.from(cookies, ([name, value]) => `${name}=${value}`).join('; ')
}

export function hasNeteaseSession(cookie: string): boolean {
  return /(?:^|;\s*)MUSIC_U=[^;]+/.test(cookie)
}

function encodeDesktopRequest(path: string, data: object): URLSearchParams {
  const uri = `/api/${path}`
  const body = JSON.stringify(data)
  const digest = createHash('md5').update(`nobody${uri}use${body}md5forencrypt`).digest('hex')
  const cipher = createCipheriv('aes-128-ecb', 'e82ckenh8dichen8', null)
  const encrypted = Buffer.concat([cipher.update(`${uri}-36cd479b6b5-${body}-36cd479b6b5-${digest}`), cipher.final()])
  return new URLSearchParams({ params: encrypted.toString('hex').toUpperCase() })
}

export function createNeteaseLogin(fetcher: typeof fetch = fetch) {
  let key = ''
  let controller = new AbortController()
  const cookies = new Map<string, string>()

  function cancel() {
    key = ''
    cookies.clear()
    controller.abort()
  }

  function request(path: string, data: object, signal: AbortSignal) {
    const now = Date.now()
    const header = {
      os: 'pc',
      osver: 'Microsoft-Windows-10-Professional-build-19045-64bit',
      appver: '3.1.17.204416',
      deviceId: DEVICE_ID,
      versioncode: '140',
      mobilename: '',
      buildver: String(Math.floor(now / 1000)),
      resolution: '1920x1080',
      channel: 'netease',
      __csrf: '',
      ...Object.fromEntries(cookies),
      requestId: `${now}_${String(randomInt(1000)).padStart(4, '0')}`,
    }
    const body = encodeDesktopRequest(path, { ...data, type: DESKTOP_QR_TYPE, e_r: false, header })
    const headers = {
      Cookie: cookieHeader(Object.entries(header).map(([name, value]) => [name, encodeURIComponent(value)])),
      'User-Agent': 'NeteaseMusic 9.0.90/5038 (iPhone; iOS 16.2; zh_CN)',
    }
    const retryFetch: typeof fetch = async (url, init) => {
      const attempt = () => fetcher(url, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) })
      try {
        return await attempt()
      }
      catch {
        await delay(300, undefined, { signal })
        return attempt()
      }
    }
    return postForm(retryFetch, `${DESKTOP_ORIGIN}/eapi/${path}`, body, headers, signal)
  }

  return {
    cancel,
    async start(): Promise<string> {
      cancel()
      controller = new AbortController()
      const { signal } = controller
      const result = await request('login/qrcode/unikey', {}, signal)
      signal.throwIfAborted()
      if (result.payload.code !== 200)
        throw new NeteaseApiError(count(result.payload.code) ?? 0)
      const nextKey = text(result.payload.unikey) ?? text(record(result.payload.data).unikey)
      if (!nextKey)
        throw new Error('NetEase Music did not return a QR key')
      key = nextKey
      updateCookies(cookies, result.cookies.map(header => header.split(';', 1)[0]!))
      cookies.delete('MUSIC_U')
      const url = new URL('/login', ORIGIN)
      url.searchParams.set('codekey', key)
      return url.href
    },
    async poll() {
      if (!key)
        return { event: 'expired' } as const
      const { signal } = controller
      try {
        const { payload, cookies: incoming } = await request('login/qrcode/client/login', { key }, signal)
        signal.throwIfAborted()
        const code = count(payload.code) ?? 0
        if (code === 803)
          updateCookies(cookies, text(payload.cookie)?.split(';') ?? [])
        updateCookies(cookies, incoming.map(header => header.split(';', 1)[0]!))
        switch (code) {
          case 800:
            cancel()
            return { event: 'expired' } as const
          case 801:
          case 802:
            cookies.delete('MUSIC_U')
            return { event: code === 801 ? 'waiting' : 'scanned' } as const
          case 803: {
            const cookie = cookieHeader(cookies)
            cancel()
            if (!hasNeteaseSession(cookie))
              throw new Error('NetEase Music did not return a login session')
            return { event: 'done', cookie } as const
          }
          default: throw new NeteaseApiError(code)
        }
      }
      catch (error) {
        if (!signal.aborted && error instanceof NeteaseApiError && error.code === VERIFICATION_REQUIRED) {
          cancel()
          return { event: 'verification' } as const
        }
        if (!signal.aborted)
          cancel()
        throw error
      }
    },
  }
}
