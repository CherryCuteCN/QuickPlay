import { createCipheriv, createPublicKey, publicEncrypt, randomBytes, constants } from 'node:crypto'

export const ORIGIN = 'https://music.163.com'
const IV = '0102030405060708'
const WEB_KEY = '0CoJUm6Qyw8W8jud'
const WEB_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDgtQn2JZ34ZC28NWYpAUd98iZ37BUrX/aKzmFbt7clFSs6sXqHauqKWqdtLkF2KexO40H1YTX8z2lSgBBOAxLsvaklV8k4cBFK9snQXE9/DDaFt6Rr7iVZMldczhC0JNgTz+SHXT6CBHuX3e9SdB1Ua44oncaTWz7OBGLbCiK45wIDAQAB
-----END PUBLIC KEY-----`

let publicKey: ReturnType<typeof createPublicKey> | undefined

function encrypt(text: string, key: string): string {
  const cipher = createCipheriv('aes-128-cbc', key, IV)
  return Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]).toString('base64')
}

function encode(data: object, csrf: string): URLSearchParams {
  const key = randomBytes(8).toString('hex')
  const paddedKey = Buffer.alloc(128)
  Buffer.from(key).reverse().copy(paddedKey, 112)
  publicKey ??= createPublicKey(WEB_PUBLIC_KEY)
  const encSecKey = publicEncrypt({ key: publicKey, padding: constants.RSA_NO_PADDING }, paddedKey)
  return new URLSearchParams({
    params: encrypt(encrypt(JSON.stringify({ ...data, csrf_token: csrf }), WEB_KEY), key),
    encSecKey: encSecKey.toString('hex'),
  })
}

export class NeteaseApiError extends Error {
  constructor(readonly code: number) {
    super(`NetEase Music API returned ${code}`)
    this.name = 'NeteaseApiError'
  }
}

export type Payload = Record<string, unknown>

export function record(value: unknown): Payload {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Payload : {}
}

export function records(value: unknown): Payload[] {
  return Array.isArray(value) ? value.map(record) : []
}

export async function postForm(fetcher: typeof fetch, url: string, body: URLSearchParams, headers: Record<string, string>, signal = AbortSignal.timeout(10_000)) {
  const response = await fetcher(url, {
    method: 'POST',
    body,
    headers: { Accept: 'application/json', ...headers },
    redirect: 'error',
    signal,
  })
  if (!response.ok) {
    const payload = record(await response.json().catch(() => null))
    throw new NeteaseApiError(typeof payload.code === 'number' ? payload.code : response.status)
  }
  return { payload: record(await response.json()), cookies: response.headers.getSetCookie() }
}

/** The upstream web client sends a WEAPI form directly to music.163.com. */
export function postNetease(fetcher: typeof fetch, path: string, data: object, cookie = '') {
  const csrf = /(?:^|;\s*)__csrf=([^;]+)/.exec(cookie)?.[1] ?? ''
  return postForm(fetcher, `${ORIGIN}/weapi/${path}`, encode(data, csrf), {
    Origin: ORIGIN,
    Referer: `${ORIGIN}/`,
    ...(cookie ? { Cookie: cookie } : {}),
  })
}

export function createNeteaseRequest(fetcher: typeof fetch, cookie?: () => string) {
  return async (path: string, data: object): Promise<Payload> => {
    const { payload } = await postNetease(fetcher, path, data, cookie?.())
    if (payload.code !== 200)
      throw new NeteaseApiError(typeof payload.code === 'number' ? payload.code : 0)
    return payload
  }
}

export type NeteaseRequest = ReturnType<typeof createNeteaseRequest>
