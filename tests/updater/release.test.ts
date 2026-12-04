import { EventEmitter } from 'node:events'
import type { ClientRequest } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { isNewerRelease, latestStableRelease, updateAssetUrl, updateMirrorUrl } from '../../packages/updater/src/release.js'

const name = 'QuickPlay-1.10.0-Setup.exe'
const releases = 'https://github.com/CherryCuteCN/QuickPlay/releases'

function mockProbe(respond: (events: EventEmitter) => void) {
  const events = new EventEmitter()
  const abort = vi.fn()
  const probe = Object.assign(events, { abort, end: () => respond(events) }) as unknown as ClientRequest
  return { request: vi.fn(() => probe), abort }
}

function redirectTo(url: string) {
  return mockProbe(events => events.emit('redirect', 302, 'HEAD', url))
}

describe('desktop releases', () => {
  it('resolves the official stable tag without calling the GitHub REST API', async () => {
    const { request, abort } = redirectTo(`${releases}/tag/v1.10.0`)
    await expect(latestStableRelease(request)).resolves.toEqual({
      tag: 'v1.10.0',
      version: '1.10.0',
    })
    expect(request).toHaveBeenCalledExactlyOnceWith({
      url: `${releases}/latest`,
      method: 'HEAD',
      redirect: 'manual',
      cache: 'no-store',
    })
    expect(abort).toHaveBeenCalledOnce()
  })

  it('supports a stable tag without a v prefix', async () => {
    const { request } = redirectTo(`${releases}/tag/1.10.0`)
    await expect(latestStableRelease(request)).resolves.toEqual({ tag: '1.10.0', version: '1.10.0' })
  })

  it.each([
    `${releases}/tag/v1.10.0-beta.1`,
    `${releases}/latest`,
    'https://github.com/other/QuickPlay/releases/tag/v1.10.0',
    'https://example.com/CherryCuteCN/QuickPlay/releases/tag/v1.10.0',
  ])('rejects an unexpected release URL %s', async (url) => {
    const { request } = redirectTo(url)
    await expect(latestStableRelease(request)).rejects.toThrow('official stable version tag')
  })

  it('distinguishes a missing release from a failed request', async () => {
    const missing = mockProbe(events => events.emit('response', { statusCode: 404 }))
    const blocked = mockProbe(events => events.emit('response', { statusCode: 403 }))
    await expect(latestStableRelease(missing.request)).resolves.toBeNull()
    await expect(latestStableRelease(redirectTo(releases).request)).resolves.toBeNull()
    await expect(latestStableRelease(blocked.request)).rejects.toThrow('HTTP 403')
  })

  it('aborts a stalled request', async () => {
    vi.useFakeTimers()
    try {
      const { request, abort } = mockProbe(() => {})
      const result = expect(latestStableRelease(request)).rejects.toThrow('timed out')
      await vi.advanceTimersByTimeAsync(15_000)
      await result
      expect(abort).toHaveBeenCalledOnce()
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('compares versions numerically and permits moving from a prerelease to its stable version', () => {
    expect(isNewerRelease('1.10.0', '1.9.12')).toBe(true)
    expect(isNewerRelease('1.10.0', '1.10.0-beta.1')).toBe(true)
    expect(isNewerRelease('1.10.0', '1.10.0')).toBe(false)
    expect(isNewerRelease('1.10.0', '1.11.0')).toBe(false)
  })
})

describe('release mirror', () => {
  const stable = { tag: 'v1.10.0', version: '1.10.0' }
  const official = new URL(`${releases}/download/v1.10.0/${name}`)
  const checksum = Buffer.alloc(64).toString('base64')

  it('mirrors release files by tag and preserves the official download as a fallback', () => {
    const mirror = updateMirrorUrl('https://mirror.example/quickplay')
    expect(mirror).not.toBeNull()
    expect(updateAssetUrl(official, checksum, stable, mirror ?? undefined).href)
      .toBe(`https://mirror.example/quickplay/v1.10.0/${name}`)
    expect(updateAssetUrl(official, checksum, stable)).toBe(official)
  })

  it('preserves the full GitHub asset URL in GH-Proxy links', () => {
    const mirror = updateMirrorUrl('https://gh-proxy.org/https://github.com/CherryCuteCN/QuickPlay/releases/download/')
    expect(mirror).not.toBeNull()
    expect(updateAssetUrl(official, checksum, stable, mirror ?? undefined).href)
      .toBe(`https://gh-proxy.org/${official.href}`)
  })

  it.each([
    'http://mirror.example/quickplay',
    'https://user:pass@mirror.example/quickplay',
    'https://mirror.example/quickplay?token=abc',
    'https://mirror.example/quickplay#fragment',
  ])('rejects unsupported mirror configuration %s', (value) => {
    expect(updateMirrorUrl(value)).toBeNull()
  })

  it('rejects nested paths, other tags, alternate hosts, and missing checksums', () => {
    expect(() => updateAssetUrl(new URL(`nested/${name}`, official), checksum, stable)).toThrow()
    expect(() => updateAssetUrl(new URL(`nested%2F${name}`, official), checksum, stable)).toThrow()
    expect(() => updateAssetUrl(new URL(`../v1.9.0/${name}`, official), checksum, stable)).toThrow()
    expect(() => updateAssetUrl(new URL(official.pathname, 'https://example.com'), checksum, stable)).toThrow()
    expect(() => updateAssetUrl(official, '', stable)).toThrow()
  })
})
