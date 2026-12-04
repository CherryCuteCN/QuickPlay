import { createCipheriv, createDecipheriv, createHmac, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, randomInt, type KeyObject } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { NeteaseApiError, postForm, record, type NeteaseRequest } from './http'

const KEY_ORIGIN = 'https://interface.music.163.com'
const PLAYER_ORIGIN = 'https://interface3.music.163.com'
const APP_VERSION = '9.5.61'
const OS = 'android'
const OS_VERSION = '12'
const USER_AGENT = 'NeteaseMusic/9.5.61.260802021928(9005061);Dalvik/2.1.0 (Linux; U; Android 12; HBN-AL00 Build/cd737a2.0)'
const DEVICE_ID = randomBytes(26).toString('hex').toUpperCase()
const ENVELOPE_KEY = Buffer.from('ab1d5a430f6bb04a3f01e81ddd72bd916d5ce591248ac128714806d7f8fb1b84', 'hex')
const REGISTRATION_SIGNING_KEY = 'mUHCwVNWJbunMqAHf5MImuirT6plvs6VSFW62MGHstFQxhBGdEoIhLItH3djc4+FB/OKty3+lL2rGeoFBpVe5g=='
const RESPONSE_KEY = Buffer.from('e82ckenh8dichen8')
const X25519_SPKI_PREFIX = Buffer.from('302a300506032b656e032100', 'hex')

interface ServerKey {
  version: string
  token: string
  publicKey: KeyObject
}

function encrypt(key: Buffer, plaintext: Buffer): Buffer {
  const cipher = createCipheriv(`aes-${key.length * 8}-ecb`, key, null)
  return Buffer.concat([cipher.update(plaintext), cipher.final()])
}

function decrypt(key: Buffer, ciphertext: Buffer): Buffer {
  const decipher = createDecipheriv(`aes-${key.length * 8}-ecb`, key, null)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}

function registrationSignature(timestamp: string, nonce: string): string {
  return createHmac('sha256', REGISTRATION_SIGNING_KEY).update(timestamp + nonce).digest('base64')
}

async function registerKey(fetcher: typeof fetch): Promise<ServerKey> {
  const timestamp = String(Date.now())
  const nonce = Array.from({ length: 16 }, () => randomInt(10)).join('')
  const form = new URLSearchParams({
    appVersion: APP_VERSION, currentKeyVersion: '', deviceId: DEVICE_ID, nonce, os: OS,
    requestType: 'active', signature: registrationSignature(timestamp, nonce), t1: '', t2: '', timestamp, uid: '',
  })
  const { payload } = await postForm(fetcher, `${KEY_ORIGIN}/api/bsr/sk/get`, form, {
    'User-Agent': USER_AGENT,
    Cookie: `deviceId=${DEVICE_ID}`,
  })
  if (payload.code !== 200)
    throw new NeteaseApiError(typeof payload.code === 'number' ? payload.code : 0)
  const data = record(payload.data)
  if (typeof data.timestamp !== 'string' && typeof data.timestamp !== 'number')
    throw new Error('NetEase Music did not return a native key timestamp')
  if (typeof data.encryptedData !== 'string' || data.signature !== registrationSignature(String(data.timestamp), nonce))
    throw new Error('NetEase Music returned an invalid native key signature')
  const key = record(JSON.parse(decrypt(ENVELOPE_KEY, Buffer.from(data.encryptedData, 'base64')).toString('utf8')))
  if (typeof key.publicKey !== 'string' || typeof key.sk !== 'string' || !key.sk || (typeof key.version !== 'number' && typeof key.version !== 'string'))
    throw new Error('NetEase Music returned an incomplete native key')
  const rawKey = Buffer.from(key.publicKey, 'base64')
  if (rawKey.length !== 32)
    throw new Error('NetEase Music returned an invalid X25519 key')
  return {
    version: String(key.version),
    token: key.sk,
    publicKey: createPublicKey({ key: Buffer.concat([X25519_SPKI_PREFIX, rawKey]), type: 'spki', format: 'der' }),
  }
}

function requestForm(data: object, server: ServerKey): URLSearchParams {
  const content = new URLSearchParams(Object.entries(data).map(([key, value]) => [key, String(value)]))
  const plaintext = Buffer.from(JSON.stringify({ content: content.toString(), queryString: 'e_r=true' }))
  const masked = encrypt(ENVELOPE_KEY, plaintext)
  const mask = randomBytes(16)
  for (let index = 0; index < masked.length; index++)
    masked[index] = masked[index]! ^ mask[index % mask.length]!
  const rotation = (mask[0]! & 0x0f) % masked.length
  const requestKey = randomBytes(16)
  const ciphertext = encrypt(requestKey, Buffer.concat([mask, masked.subarray(rotation), masked.subarray(0, rotation)]))

  const { publicKey, privateKey } = generateKeyPairSync('x25519')
  const ephemeral = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)
  const shared = diffieHellman({ privateKey, publicKey: server.publicKey })
  const wrappingKey = Buffer.from(hkdfSync('sha256', shared, Buffer.alloc(32), ephemeral, 16))
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-128-gcm', wrappingKey, iv)
  const wrappedKey = Buffer.concat([
    ephemeral, iv, cipher.update(`${requestKey.toString('base64')}|${OS}|${server.token}`), cipher.final(), cipher.getAuthTag(),
  ])
  return new URLSearchParams({
    C: ciphertext.toString('base64url'),
    S: wrappedKey.toString('base64'),
    R: encrypt(ENVELOPE_KEY, Buffer.from(`${server.version}|`)).toString('base64'),
  })
}

function decodePlayerResponse(bytes: Buffer) {
  if (bytes[0] === 0x7b) {
    try {
      return record(JSON.parse(bytes.toString('utf8')))
    }
    catch {
      // An encrypted response can also start with an opening brace byte.
    }
  }
  const decoded = decrypt(RESPONSE_KEY, bytes)
  const plaintext = decoded[0] === 0x1f && decoded[1] === 0x8b ? gunzipSync(decoded) : decoded
  return record(JSON.parse(plaintext.toString('utf8')))
}

/** Authenticated native player requests share a key registration per source. */
export function createNeteaseNativePlayer(fetcher: typeof fetch) {
  let registration: Promise<ServerKey> | undefined

  return (session: Record<string, string>): NeteaseRequest => async (path, data) => {
    const pending = registration ??= registerKey(fetcher)
    try {
      const key = await pending
      const build = String(Math.floor(Date.now() / 1000))
      const cookie = {
        ...session,
        os: OS,
        appver: APP_VERSION,
        osver: OS_VERSION,
        deviceId: DEVICE_ID,
        sDeviceId: DEVICE_ID,
        buildver: build,
      }
      const response = await fetcher(`${PLAYER_ORIGIN}/xeapi/${path}`, {
        method: 'POST',
        body: requestForm(data, key),
        headers: {
          'User-Agent': USER_AGENT,
          'X-Client-Enc-State': 'ENCRYPTED',
          'x-aeapi': 'true',
          'x-deviceid': DEVICE_ID,
          'x-sdeviceid': DEVICE_ID,
          'x-os': OS,
          'x-appver': APP_VERSION,
          'x-osver': OS_VERSION,
          'x-buildver': build,
          'x-music-u': session.MUSIC_U ?? '',
          Cookie: Object.entries(cookie).map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('; '),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok)
        throw new NeteaseApiError(response.status)
      const payload = decodePlayerResponse(Buffer.from(await response.arrayBuffer()))
      if (payload.code !== 200)
        throw new NeteaseApiError(typeof payload.code === 'number' ? payload.code : 0)
      return payload
    }
    catch (error) {
      if (registration === pending)
        registration = undefined
      throw error
    }
  }
}
