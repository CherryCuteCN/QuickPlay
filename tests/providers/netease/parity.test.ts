import { createCipheriv, createDecipheriv, createHash, createHmac, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { neteaseQualities, playNetease } from '../../../packages/providers/src/netease/play'
import { createNeteaseLogin, createNeteaseMusicSource, createNeteaseRequest, getNeteaseProfile } from '../../../packages/providers/src/netease/source'
import { librarySettings } from '../../../shared/library'

const cookie = 'MUSIC_U=test-session; __csrf=test-csrf'
const song = { id: 123, name: 'Track', dt: 210000, ar: [], al: { id: 456, name: 'Album' } }
const profile = {
  id: '42',
  nickname: 'Listener',
  subscription: { membership: 'vip', expiresAt: null, autoRenew: null, renewPeriod: null },
} as const

function routeFetch(routes: Record<string, object>) {
  return vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input)).pathname
    const result = routes[path]
    if (!result)
      throw new Error(`Unexpected request to ${path}`)
    return Response.json({ code: 200, ...result })
  })
}

function decodeDesktopRequest(init: RequestInit | undefined) {
  const form = init?.body as URLSearchParams
  const decipher = createDecipheriv('aes-128-ecb', 'e82ckenh8dichen8', null)
  const plaintext = Buffer.concat([decipher.update(Buffer.from(form.get('params')!, 'hex')), decipher.final()]).toString()
  const [path, body, digest] = plaintext.split('-36cd479b6b5-')
  return { path, body: body!, digest }
}

describe('NetEase account', () => {
  it('uses desktop EAPI type 3 with the same device identity and session cookies throughout the scan', async () => {
    let attempt = 0
    let deviceId: string | undefined
    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      const endpoint = new URL(String(url))
      expect(endpoint.origin).toBe('https://interfacepc.music.163.com')
      expect(init?.method).toBe('POST')
      expect(init?.redirect).toBe('error')
      const headers = new Headers(init?.headers)
      expect(headers.has('X-Forwarded-For')).toBe(false)
      expect(headers.has('X-Real-IP')).toBe(false)
      expect(init?.body).toBeInstanceOf(URLSearchParams)
      const { path, body, digest } = decodeDesktopRequest(init)
      expect(path).toBe(endpoint.pathname.replace('/eapi/', '/api/'))
      expect(digest).toBe(createHash('md5').update(`nobody${path}use${body}md5forencrypt`).digest('hex'))
      const payload = JSON.parse(body)
      expect(payload).toMatchObject({ type: 3, e_r: false, header: { os: 'pc' } })
      deviceId ??= payload.header.deviceId
      expect(deviceId).toMatch(/^[0-9A-F]{52}$/)
      expect(payload.header.deviceId).toBe(deviceId)
      expect(headers.get('Cookie')).toContain(`deviceId=${deviceId}`)
      if (endpoint.pathname === '/eapi/login/qrcode/unikey') {
        expect(payload.header.NMTID).toBeUndefined()
        const responseHeaders = new Headers()
        responseHeaders.append('Set-Cookie', 'NMTID=issued-context; Path=/')
        responseHeaders.append('Set-Cookie', 'ignored=other; Path=/')
        return Response.json({ code: 200, unikey: 'qr/test' }, { headers: responseHeaders })
      }
      expect(endpoint.pathname).toBe('/eapi/login/qrcode/client/login')
      expect(payload.key).toBe('qr/test')
      expect(payload.header.NMTID).toBe(attempt === 0 ? 'issued-context' : 'rotated-context')
      const codes = [801, 802, 803]
      const responseHeaders = new Headers()
      if (attempt === 0)
        responseHeaders.append('Set-Cookie', 'NMTID=rotated-context; Path=/')
      if (attempt === 2) {
        responseHeaders.append('Set-Cookie', 'MUSIC_U=test-session; HttpOnly; Secure; Path=/')
        responseHeaders.append('Set-Cookie', '__csrf=test-csrf; Path=/')
      }
      return Response.json({ code: codes[attempt++] }, { headers: responseHeaders })
    })
    const login = createNeteaseLogin(fetcher)
    await expect(login.start()).resolves.toBe('https://music.163.com/login?codekey=qr%2Ftest')
    await expect(login.poll()).resolves.toEqual({ event: 'waiting' })
    await expect(login.poll()).resolves.toEqual({ event: 'scanned' })
    await expect(login.poll()).resolves.toEqual({ event: 'done', cookie: `NMTID=rotated-context; ${cookie}` })
    await expect(login.poll()).resolves.toEqual({ event: 'expired' })
  })

  it('accepts a nested QR key and filters cookies in the successful response body', async () => {
    const fetcher = routeFetch({
      '/eapi/login/qrcode/unikey': { data: { unikey: 'qr/test' } },
      '/eapi/login/qrcode/client/login': { code: 803, cookie: `${cookie}; ignored=other` },
    })
    const login = createNeteaseLogin(fetcher)
    await expect(login.start()).resolves.toBe('https://music.163.com/login?codekey=qr%2Ftest')
    await expect(login.poll()).resolves.toEqual({ event: 'done', cookie })
  })

  it.each([200, 400])('reports an official verification challenge with HTTP %s', async (status) => {
    const fetcher = vi.fn<typeof fetch>(async url => String(url).endsWith('/unikey')
      ? Response.json({ code: 200, unikey: 'qr/test' })
      : Response.json({ code: 8821, message: 'Verification required' }, { status }),
    )
    const login = createNeteaseLogin(fetcher)
    await login.start()
    await expect(login.poll()).resolves.toEqual({ event: 'verification' })
    await expect(login.poll()).resolves.toEqual({ event: 'expired' })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('combines authenticated account and subscription data', async () => {
    const expiry = 2_000_000_000_000
    const fetcher = routeFetch({
      '/weapi/w/nuser/account/get': { account: { id: 42, vipType: 11 }, profile: { userId: 42, nickname: 'Listener' } },
      '/weapi/nuser/account/get': { account: { id: 42, vipType: 11 }, profile: { userId: 42, nickname: 'Listener' } },
      '/weapi/music-vip-membership/client/vip/info': {
        data: { redplus: { expireTime: expiry, autoRenew: true }, musicPackage: { expireTime: expiry } },
      },
    })
    await expect(getNeteaseProfile(createNeteaseRequest(fetcher, () => cookie))).resolves.toMatchObject({
      id: '42', nickname: 'Listener', subscription: { membership: 'svip', expiresAt: expiry, autoRenew: true },
    })
    expect(fetcher.mock.calls.every(([, init]) => new Headers(init?.headers).get('Cookie') === cookie)).toBe(true)
  })

  it('rejects a session when the login status and account endpoint identify different users', async () => {
    const fetcher = routeFetch({
      '/weapi/w/nuser/account/get': { profile: { userId: 42 } },
      '/weapi/nuser/account/get': { account: { id: 43 }, profile: { userId: 43 } },
    })
    await expect(getNeteaseProfile(createNeteaseRequest(fetcher, () => cookie))).resolves.toBeNull()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('retries an interrupted QR request once without changing the request', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(Response.json({ code: 200, unikey: 'qr/test' }))
    await expect(createNeteaseLogin(fetcher).start()).resolves.toContain('codekey=qr%2Ftest')
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls[0]?.[1]?.body).toBe(fetcher.mock.calls[1]?.[1]?.body)
  })

  it('aborts a cancelled poll without retrying it', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ code: 200, unikey: 'qr/test' }))
      .mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
        const signal = init!.signal!
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      }))
    const login = createNeteaseLogin(fetcher)
    await login.start()
    const poll = login.poll()
    login.cancel()
    await expect(poll).rejects.toMatchObject({ name: 'AbortError' })
    await expect(login.poll()).resolves.toEqual({ event: 'expired' })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})

describe('NetEase personal library', () => {
  it('returns guest shelves without contacting the upstream and keeps the provider setting', async () => {
    const fetcher = routeFetch({})
    const source = createNeteaseMusicSource({ fetch: fetcher })
    await expect(source.library({ section: 'liked' })).resolves.toMatchObject({ signedIn: false, songs: [] })
    await expect(source.library({ section: 'playlists' })).resolves.toMatchObject({ signedIn: false, playlists: [] })
    await expect(source.library({ section: 'recent' })).resolves.toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
    expect(librarySettings({ provider: 'netease' }).provider).toBe('netease')
  })

  it('opens the account liked playlist and omits its duplicate from the playlist shelf', async () => {
    const fetcher = routeFetch({
      '/weapi/user/playlist': { more: true, total: 3, playlist: [
        { id: 5, userId: 42, specialType: 5, name: 'Liked' },
        { id: 6, userId: 12, name: 'Saved playlist' },
      ] },
      '/weapi/v6/playlist/detail': { playlist: { id: 5, name: 'Liked', trackCount: 2, trackIds: [{ id: 123 }, { id: 124 }] } },
      '/weapi/v3/song/detail': { songs: [song] },
    })
    const source = createNeteaseMusicSource({ fetch: fetcher, cookie: () => cookie, profile: async () => profile })
    await expect(source.library({ section: 'liked', limit: 1 })).resolves.toMatchObject({
      signedIn: true, songs: [{ id: '123' }], total: 2, hasMore: true,
    })
    await expect(source.library({ section: 'playlists', limit: 2 })).resolves.toMatchObject({
      signedIn: true, playlists: [{ id: '6', system: null }], total: 2, hasMore: true,
    })
  })
})

describe('NetEase playback parity', () => {
  it('opens the native master for a paid track when the account has no VIP', async () => {
    const server = generateKeyPairSync('x25519')
    const serverKey = server.publicKey.export({ type: 'spki', format: 'der' })
    const envelopeKey = Buffer.from('ab1d5a430f6bb04a3f01e81ddd72bd916d5ce591248ac128714806d7f8fb1b84', 'hex')
    const register = vi.fn<typeof fetch>(async (_url, init) => {
      const form = init?.body
      if (!(form instanceof URLSearchParams))
        throw new Error('Expected a key registration form')
      const timestamp = form.get('timestamp')!
      const signature = createHmac('sha256', 'mUHCwVNWJbunMqAHf5MImuirT6plvs6VSFW62MGHstFQxhBGdEoIhLItH3djc4+FB/OKty3+lL2rGeoFBpVe5g==')
        .update(timestamp + form.get('nonce')).digest('base64')
      expect(form.get('signature')).toBe(signature)
      expect(new Headers(init?.headers).get('Cookie')).not.toContain('MUSIC_U')
      const key = { publicKey: serverKey.subarray(-32).toString('base64'), sk: 'test-key', version: 1 }
      const algorithm = createCipheriv('aes-256-ecb', envelopeKey, null)
      const encryptedData = Buffer.concat([algorithm.update(JSON.stringify(key)), algorithm.final()]).toString('base64')
      return Response.json({ code: 200, data: { timestamp, signature, encryptedData } })
    })
    const masterUrl = 'https://m701.music.126.net/master.flac'
    const native = vi.fn<typeof fetch>(async (_url, init) => {
      const headers = new Headers(init?.headers)
      expect(headers.get('x-music-u')).toBe('test-session')
      expect(headers.get('x-client-enc-state')).toBe('ENCRYPTED')
      const form = init?.body
      if (!(form instanceof URLSearchParams))
        throw new Error('Expected a native player form')
      expect(Array.from(form.keys())).toEqual(['C', 'S', 'R'])

      const wrapped = Buffer.from(form.get('S')!, 'base64')
      const ephemeral = wrapped.subarray(0, 32)
      const publicKey = createPublicKey({ key: Buffer.concat([serverKey.subarray(0, -32), ephemeral]), type: 'spki', format: 'der' })
      const shared = diffieHellman({ privateKey: server.privateKey, publicKey })
      const key = Buffer.from(hkdfSync('sha256', shared, Buffer.alloc(32), ephemeral, 16))
      const unpack = createDecipheriv('aes-128-gcm', key, wrapped.subarray(32, 44))
      unpack.setAuthTag(wrapped.subarray(-16))
      const [secret, os, token] = Buffer.concat([unpack.update(wrapped.subarray(44, -16)), unpack.final()]).toString().split('|')
      expect([os, token]).toEqual(['android', 'test-key'])
      const outer = createDecipheriv('aes-128-ecb', Buffer.from(secret!, 'base64'), null)
      const packet = Buffer.concat([outer.update(Buffer.from(form.get('C')!, 'base64url')), outer.final()])
      const mask = packet.subarray(0, 16)
      const rotated = packet.subarray(16)
      const offset = (mask[0]! & 0x0f) % rotated.length
      const inner = createDecipheriv('aes-256-ecb', envelopeKey, null)
      const unmasked = Buffer.from(rotated.map((_byte, index) => rotated[(index + rotated.length - offset) % rotated.length]! ^ mask[index % mask.length]!))
      const fields = JSON.parse(Buffer.concat([inner.update(unmasked), inner.final()]).toString())
      const params = new URLSearchParams(fields.content)
      expect(params.get('ids')).toBe('[123]')
      expect(params.get('encodeType')).toBe('flac')
      const level = params.get('level')!
      const payload = { code: 200, data: [{ id: 123, code: 200, level, url: level === 'jymaster' ? masterUrl : 'https://m701.music.126.net/other.flac', type: 'flac' }] }
      const cipher = createCipheriv('aes-128-ecb', 'e82ckenh8dichen8', null)
      return new Response(new Uint8Array(Buffer.concat([cipher.update(gzipSync(JSON.stringify(payload))), cipher.final()])))
    })
    const web = routeFetch({
      '/weapi/v3/song/detail': {
        songs: [{ ...song, fee: 8 }],
        privileges: [{ id: 123, payed: 3, plLevel: 'hires', maxBrLevel: 'hires' }],
      },
      '/weapi/song/enhance/player/url/v1': { data: [
        { id: 123, code: 200, level: 'lossless', url: 'https://m804.music.126.net/track.flac', type: 'flac' },
      ] },
    })
    const source = createNeteaseMusicSource({
      cookie: () => cookie,
      profile: async () => ({ ...profile, subscription: { ...profile.subscription, membership: 'free' } }),
      fetch: (url, init) => {
        const path = new URL(String(url)).pathname
        if (path === '/api/bsr/sk/get')
          return register(url, init)
        if (path === '/xeapi/song/enhance/player/url/v1') {
          expect(new URL(String(url)).hostname).toBe('interface3.music.163.com')
          return native(url, init)
        }
        return web(url, init)
      },
    })

    const menu = await source.qualities('123')
    expect(menu.offers.find(offer => offer.id === 'jymaster')).toMatchObject({ reachable: true, membership: 'free' })
    await expect(source.play('123', 'master')).resolves.toMatchObject({ url: masterUrl, delivered: 'master' })
    expect(register).toHaveBeenCalledTimes(1)
    expect(native).toHaveBeenCalled()
    expect(web.mock.calls.some(([url]) => new URL(String(url)).pathname.startsWith('/eapi/'))).toBe(false)
  })

  it.each([0, 3])('checks high-quality streams for a purchase marker of %i', async (payed) => {
    const web = vi.fn(async (path: string, data: object) => {
      if (path === 'v3/song/detail') {
        return {
          songs: [{ ...song, fee: payed ? 8 : 4 }],
          privileges: [{ id: 123, payed, plLevel: 'hires', playMaxBrLevel: 'jymaster' }],
        }
      }
      const level = !payed ? 'standard' : 'level' in data && data.level === 'hires' ? 'hires' : 'lossless'
      return { data: [{ id: 123, url: 'https://m804.music.126.net/track.flac', level, code: 200 }] }
    })
    const desktop = vi.fn(async () => ({ data: [] }))
    const requests = { web, desktop }
    const listener = Promise.resolve('free' as const)

    const menu = await neteaseQualities(requests, '123', listener)
    expect(menu.offers.find(offer => offer.id === 'jymaster')).toMatchObject({
      reachable: false, membership: 'svip', streamUnavailable: true,
    })
    for (const id of ['hires', 'lossless']) {
      expect(menu.offers.find(offer => offer.id === id)).toMatchObject({
        reachable: Boolean(payed), membership: payed ? 'free' : 'vip',
      })
    }

    web.mockClear()
    await expect(playNetease(requests, '123', 'auto', listener)).resolves.toMatchObject({
      delivered: payed ? 'hires' : 'standard',
    })
    expect(web.mock.calls.filter(([, data]) => 'level' in data && data.level === 'jymaster')).toHaveLength(1)
  })

  it.each([
    { level: 'jymaster', freeTrialInfo: null, plLevel: 'lossless' },
    { level: 'lossless', freeTrialInfo: null, plLevel: 'lossless' },
    { level: 'jymaster', freeTrialInfo: { start: 0, end: 30 }, plLevel: 'jymaster' },
  ])('verifies master access with the signed-in desktop player (%j)', async ({ level, freeTrialInfo, plLevel }) => {
    const track = { id: 123, code: 200, url: 'https://m10.music.126.net/track.flac', type: 'flac' }
    const web = routeFetch({
      '/weapi/v3/song/detail': {
        songs: [{ ...song, sq: { size: 45000000 } }],
        privileges: [{ id: 123, plLevel, playMaxBrLevel: 'jymaster' }],
      },
      '/weapi/song/enhance/player/url/v1': { data: [{ ...track, level: 'lossless' }] },
    })
    const desktop = vi.fn<typeof fetch>(async (_url, init) => {
      expect(new Headers(init?.headers).get('Cookie')).toContain('MUSIC_U=test-session')
      const { path, body } = decodeDesktopRequest(init)
      expect(path).toBe('/api/song/enhance/player/url/v1')
      expect(JSON.parse(body)).toMatchObject({
        ids: '[123]', level: 'jymaster', encodeType: 'flac', e_r: false,
        header: { os: 'pc', MUSIC_U: 'test-session', __csrf: 'test-csrf' },
      })
      return Response.json({ code: 200, data: [{ ...track, level, freeTrialInfo }] })
    })
    const source = createNeteaseMusicSource({
      cookie: () => cookie,
      profile: async () => ({ ...profile, subscription: { ...profile.subscription, membership: 'free' } }),
      fetch: (url, init) => new URL(String(url)).origin === 'https://interfacepc.music.163.com' ? desktop(url, init) : web(url, init),
    })

    const hasMaster = level === 'jymaster' && !freeTrialInfo
    const expected = hasMaster ? 'master' : 'lossless'
    const menu = await source.qualities('123')
    expect(menu).toMatchObject({ accountMembership: 'free', best: expected })
    expect(menu.offers.find(offer => offer.id === 'jymaster')).toMatchObject({
      available: true, reachable: hasMaster, membership: hasMaster ? 'free' : 'svip',
    })
    await expect(source.play('123', 'master')).resolves.toMatchObject({
      delivered: expected, deliveredTierId: hasMaster ? 'jymaster' : 'lossless',
    })
    await expect(source.play('123', 'auto')).resolves.toMatchObject({ delivered: expected })
    expect(desktop).toHaveBeenCalledTimes(3)
    expect(web.mock.calls.filter(([url]) => String(url).endsWith('/player/url/v1'))).toHaveLength(hasMaster ? 0 : 3)
  })

  it.each([null, { start: 0, end: 30 }])('uses the purchase stream only if it is full length (%j)', async (freeTrialInfo) => {
    const source = createNeteaseMusicSource({
      cookie: () => cookie,
      profile: async () => ({ ...profile, subscription: { ...profile.subscription, membership: 'free' } }),
      fetch: routeFetch({
        '/weapi/v3/song/detail': {
          songs: [{ ...song, fee: 4 }],
          privileges: [{ id: 123, plLevel: 'none', maxBrLevel: 'lossless' }],
        },
        '/weapi/song/enhance/player/url/v1': { data: [
          { id: 123, code: 200, url: 'https://m10.music.126.net/purchase.flac', level: 'lossless', freeTrialInfo },
        ] },
      }),
    })

    const menu = await source.qualities('123')
    expect(menu.accountMembership).toBe('free')
    expect(menu.best).toBe(freeTrialInfo ? null : 'lossless')
    const playback = await source.play('123', 'auto')
    if (freeTrialInfo) {
      expect(playback).toBeNull()
    }
    else {
      expect(playback).toMatchObject({ url: 'https://m10.music.126.net/purchase.flac', delivered: 'lossless', shortfall: null })
      await expect(source.play('123', 'standard')).resolves.toMatchObject({ delivered: 'lossless', shortfall: null })
    }
  })

  it('exposes the complete tier menu, including known missing, locked and playable tiers', async () => {
    const source = createNeteaseMusicSource({ fetch: routeFetch({
      '/weapi/v3/song/detail': {
        songs: [{ ...song, h: { br: 320000 }, l: { br: 128000 }, sq: { size: 45000000 } }],
        privileges: [{ id: 123, st: 0, plLevel: 'exhigh', maxBrLevel: 'lossless' }],
      },
      '/weapi/song/enhance/player/url/v1': { data: [
        { id: 123, code: 200, url: 'https://m10.music.126.net/track.mp3', level: 'exhigh', br: 320000, type: 'mp3' },
      ] },
    }) })
    const menu = await source.qualities('123')
    expect(menu.best).toBe('high')
    expect(menu.offers).toEqual(expect.arrayContaining([
      expect.objectContaining({ quality: 'lossless', available: true, reachable: false, membership: 'vip' }),
      expect.objectContaining({ quality: 'hires', available: false, reachable: false, declaredBytes: 0 }),
      expect.objectContaining({ quality: 'high', available: true, reachable: true }),
    ]))
    await expect(source.play('123', 'lossless')).resolves.toMatchObject({
      delivered: 'high', shortfall: 'account', available: ['high', 'standard'],
      tiers: expect.arrayContaining([expect.objectContaining({ id: 'exhigh', reachable: true })]),
    })
  })

  it.each(['hires', 'none'])('recognizes a master in playMaxBrLevel when maxBrLevel is %s', async (maxBrLevel) => {
    const source = createNeteaseMusicSource({ fetch: routeFetch({
      '/weapi/v3/song/detail': {
        songs: [song],
        privileges: [{ id: 123, plLevel: 'standard', maxBrLevel, playMaxBrLevel: 'jymaster' }],
      },
    }) })
    const menu = await source.qualities('123')
    expect(menu.offers.find(offer => offer.id === 'jymaster')).toMatchObject({
      available: true, reachable: false, declaredBytes: null,
    })
  })

  it.each(['jymaster', 'hires'])('uses the actual %s stream to verify a master missing from song detail', async (level) => {
    const player = { data: [
      { id: 123, url: 'https://m10.music.126.net/track.flac', level, type: 'flac', size: 60000000 },
    ] }
    const fetcher = routeFetch({
      '/weapi/v3/song/detail': {
        songs: [{ ...song, hr: { br: 2000000 } }],
        privileges: [{ id: 123, plLevel: 'hires', maxBrLevel: 'hires' }],
      },
      '/eapi/song/enhance/player/url/v1': player,
      '/weapi/song/enhance/player/url/v1': player,
    })
    const source = createNeteaseMusicSource({
      fetch: fetcher,
      cookie: () => cookie,
      profile: async () => ({ ...profile, subscription: { ...profile.subscription, membership: 'svip' } }),
    })
    const master = level === 'jymaster'
    const expected = { available: master, reachable: master, declaredBytes: master ? 60000000 : null }
    const menu = await source.qualities('123')
    expect(menu.offers.find(offer => offer.id === 'jymaster')).toMatchObject(expected)
    expect(menu.best).toBe(master ? 'master' : 'hires')

    fetcher.mockClear()
    const playback = await source.play('123', 'master')
    expect(playback).toMatchObject({ delivered: master ? 'master' : 'hires', shortfall: null })
    expect(playback?.tiers?.find(offer => offer.id === 'jymaster')).toMatchObject(expected)
    const playerPaths = fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname).filter(path => path.endsWith('/player/url/v1'))
    expect(playerPaths).toEqual(master
      ? ['/eapi/song/enhance/player/url/v1']
      : ['/eapi/song/enhance/player/url/v1', '/weapi/song/enhance/player/url/v1'])
  })

  it('decodes YRC word starts and durations, preserving fallback LRC and matched glosses', async () => {
    const source = createNeteaseMusicSource({ fetch: routeFetch({
      '/weapi/song/lyric/v1': {
        yrc: { lyric: '{"t":0,"c":[]}\n[3000,1000](3000,400,0)你(3400,600,0)好' },
        lrc: { lyric: '[00:03.00]你好' },
        tlyric: { lyric: '[00:03.01]Hello' },
      },
    }) })
    await expect(source.lyricSheet('123')).resolves.toMatchObject({
      format: 'yrc',
      wordTimed: true,
      lines: [{
        time: 3, end: 4, text: '你好', translation: 'Hello',
        words: [{ start: 3, end: 3.4, text: '你' }, { start: 3.4, end: 4, text: '好' }],
      }],
    })
    const fallback = createNeteaseMusicSource({ fetch: routeFetch({
      '/weapi/song/lyric/v1': { yrc: { lyric: 'invalid' }, lrc: { lyric: '[00:03.00]你好' } },
    }) })
    await expect(fallback.lyricSheet('123')).resolves.toMatchObject({ format: 'lrc', wordTimed: false, lines: [{ text: '你好' }] })
  })
})
