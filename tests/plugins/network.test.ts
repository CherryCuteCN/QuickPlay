import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { pluginStream, servePluginAudio } from '../../electron/modules/plugins/audio'
import type { MusicPluginManifest } from '@quickplay/plugins/host'
import { getPluginJson } from '../../packages/plugins/src/network'
import { servePublicFetch } from '../../packages/plugins/src/public-fetch'

const { resolve4, request } = vi.hoisted(() => ({ resolve4: vi.fn(), request: vi.fn() }))
vi.mock('node:dns/promises', () => ({
  Resolver: class {
    resolve4 = resolve4
    cancel() {}
  },
}))
vi.mock('node:https', () => ({ request }))

const url = new URL('https://music.example.com/v1/search?q=example')

function answer(
  statusCode: number,
  content: string,
  headers: Record<string, string> = { 'content-type': 'application/json', location: 'http://127.0.0.1/' },
): void {
  request.mockImplementation((_options, callback) => {
    const response = Object.assign(Readable.from([Buffer.from(content)]), {
      statusCode,
      headers,
    })
    return Object.assign(new EventEmitter(), {
      end: () => callback(response),
      setTimeout: () => {},
    })
  })
}

beforeEach(() => {
  resolve4.mockReset().mockResolvedValue(['1.1.1.1'])
  request.mockReset()
})

describe('provider HTTPS transport', () => {
  it('connects to the checked address with the declared TLS name and no shared agent', async () => {
    answer(200, '{"items":[]}')
    await expect(getPluginJson(url, new AbortController().signal)).resolves.toEqual({ items: [] })
    expect(resolve4).toHaveBeenCalledWith('music.example.com.')
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      hostname: '1.1.1.1',
      servername: 'music.example.com',
      rejectUnauthorized: true,
      path: '/v1/search?q=example',
      agent: false,
      headers: { host: 'music.example.com', accept: 'application/json', 'accept-encoding': 'identity' },
    }), expect.any(Function))
  })

  it('rejects DNS answers containing private addresses without opening a connection', async () => {
    resolve4.mockResolvedValue(['1.1.1.1', '169.254.169.254'])
    await expect(getPluginJson(url, new AbortController().signal)).rejects.toThrow('public IPv4')
    expect(request).not.toHaveBeenCalled()
  })

  it('streams a ranged audio response from the fixed endpoint through an app URL', async () => {
    const manifest: MusicPluginManifest = {
      apiVersion: 1,
      id: 'plugin-demo',
      name: 'Demo',
      version: '1.0.0',
      capabilities: {
        musicProvider: { origin: url.origin, search: '/v1/search', audio: '/v1/audio', quality: 'standard' },
      },
    }
    const controller = new AbortController()
    const stream = pluginStream({ manifest, signal: controller.signal }, 'A12')!
    const audioUrl = new URL(stream.url)
    answer(206, 'mp3', {
      'content-type': 'audio/mpeg',
      'content-length': '3',
      'content-range': 'bytes 1-3/4',
      'set-cookie': 'remote=session',
    })
    const result = await servePluginAudio(new Request(audioUrl, { headers: { range: 'bytes=1-' } }), audioUrl)
    expect(result.status).toBe(206)
    expect(result.headers.get('set-cookie')).toBeNull()
    expect(await result.text()).toBe('mp3')
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      path: '/v1/audio?id=A12',
      headers: { host: 'music.example.com', range: 'bytes=1-', 'accept-encoding': 'identity' },
    }), expect.any(Function))
    controller.abort()
    expect((await servePluginAudio(new Request(audioUrl), audioUrl)).status).toBe(404)
  })

  it('does not follow redirects and rejects oversized JSON', async () => {
    answer(302, '')
    await expect(getPluginJson(url, new AbortController().signal)).rejects.toThrow('Invalid plugin JSON')
    expect(request).toHaveBeenCalledTimes(1)
    answer(200, 'x'.repeat(257 * 1024))
    await expect(getPluginJson(url, new AbortController().signal)).rejects.toThrow('response too large')
  })
})


function pluginRequest(target: string, method = 'GET', headers: Array<[string, string]> = [], body = ''): Request {
  return new Request('app://plugin-ui/token/fetch', {
    method: 'POST',
    body: `${JSON.stringify({ url: target, method, headers, redirect: 'follow' })}\n${body}`,
  })
}

describe('framework public fetch', () => {
  it('uses pinned HTTPS and forwards only permitted plugin-supplied headers', async () => {
    answer(201, '{"created":true}', { 'content-type': 'application/json', 'set-cookie': 'private=value', 'x-feature': 'enabled' })
    const response = await servePublicFetch(pluginRequest('https://api.example.com/resource', 'POST', [
      ['authorization', 'Bearer plugin-secret'],
      ['content-type', 'application/json'],
      ['cookie', 'app-session=unsafe'],
      ['host', 'elsewhere.example.com'],
    ], '{"draft":1}'), new AbortController().signal)
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ created: true })
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(response.headers.get('x-feature')).toBe('enabled')
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      hostname: '1.1.1.1',
      servername: 'api.example.com',
      headers: {
        authorization: 'Bearer plugin-secret',
        'content-type': 'application/json',
        'content-length': '11',
        host: 'api.example.com',
        'accept-encoding': 'identity',
      },
    }), expect.any(Function))
  })

  it('blocks local destinations both before DNS and when public names resolve to a private address', async () => {
    const signal = new AbortController().signal
    for (const blocked of ['file:///etc/passwd', 'https://127.0.0.1', 'https://app.local', 'http://example.com']) {
      expect((await servePublicFetch(pluginRequest(blocked), signal)).status).toBe(400)
    }
    expect(resolve4).not.toHaveBeenCalled()
    resolve4.mockResolvedValue(['127.0.0.1'])
    expect((await servePublicFetch(pluginRequest('https://api.example.com'), signal)).status).toBe(502)
    expect(request).not.toHaveBeenCalled()
  })

  it('revalidates redirects and does not forward authorization to another origin', async () => {
    const signal = new AbortController().signal
    answer(302, '', { location: 'https://127.0.0.1/' })
    expect((await servePublicFetch(pluginRequest('https://api.example.com'), signal)).status).toBe(400)
    expect(request).toHaveBeenCalledTimes(1)

    request.mockReset().mockImplementation((options, callback) => {
      const response = options.servername === 'api.example.com'
        ? { statusCode: 302, headers: { location: 'https://public.example.com/data' } }
        : { statusCode: 200, headers: { 'content-type': 'application/json' } }
      return Object.assign(new EventEmitter(), {
        end: () => callback(Object.assign(Readable.from([Buffer.from('{}')]), response)),
        setTimeout: () => {},
      })
    })
    const result = await servePublicFetch(pluginRequest('https://api.example.com', 'GET', [
      ['authorization', 'Bearer plugin-secret'], ['x-api-key', 'secret'], ['accept', 'application/json'],
    ]), signal)
    expect(result.status).toBe(200)
    expect(result.headers.get('x-quickplay-response-url')).toBe('https://public.example.com/data')
    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[1]![0].headers).toEqual({
      accept: 'application/json', host: 'public.example.com', 'accept-encoding': 'identity',
    })
  })

  it('blocks cross-origin request body replay and permits same-origin 307', async () => {
    const signal = new AbortController().signal
    answer(307, '', { location: 'https://other.example.com/' })
    expect((await servePublicFetch(pluginRequest('https://api.example.com', 'POST', [], 'private body'), signal)).status).toBe(400)
    expect(request).toHaveBeenCalledTimes(1)

    request.mockReset().mockImplementation((options, callback) => {
      const response = options.path === '/'
        ? { statusCode: 307, headers: { location: '/upload' } }
        : { statusCode: 200, headers: { 'content-type': 'application/json' } }
      return Object.assign(new EventEmitter(), {
        end: () => callback(Object.assign(Readable.from([Buffer.from('{}')]), response)),
        setTimeout: () => {},
      })
    })
    expect((await servePublicFetch(pluginRequest('https://api.example.com', 'POST', [['x-api-key', 'local']], 'private body'), signal)).status)
      .toBe(200)
    expect(request.mock.calls[1]![0]).toMatchObject({
      method: 'POST', path: '/upload', headers: { 'x-api-key': 'local', 'content-length': '12' },
    })
  })

  it('rejects oversized responses', async () => {
    answer(200, 'x'.repeat(8 * 1024 * 1024 + 1))
    const result = await servePublicFetch(pluginRequest('https://api.example.com'), new AbortController().signal)
    expect(result.status).toBe(502)
  })
})
