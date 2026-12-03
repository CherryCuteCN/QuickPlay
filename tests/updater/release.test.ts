import { describe, expect, it, vi } from 'vitest'
import { isNewerRelease, latestStableRelease, updateAssetUrl, updateMirrorUrl } from '../../packages/updater/src/release.js'

const name = 'QuickPlay-1.10.0-Setup.exe'
const release = {
  tag_name: 'v1.10.0',
  draft: false,
  prerelease: false,
  assets: [{ name, state: 'uploaded' }, { name: 'pending.exe', state: 'new' }],
}

describe('desktop releases', () => {
  it('gets the official stable tag and retains only uploaded assets', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(release))
    await expect(latestStableRelease(request)).resolves.toEqual({
      tag: 'v1.10.0',
      version: '1.10.0',
      assets: new Set([name]),
    })
    expect(request.mock.calls[0]?.[0]).toBe('https://api.github.com/repos/CherryCuteCN/QuickPlay/releases/latest')
  })

  it.each([
    { ...release, draft: true },
    { ...release, prerelease: true },
    { ...release, tag_name: 'v1.10.0-beta.1' },
  ])('rejects unpublished or non-stable releases', async (body) => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body))
    await expect(latestStableRelease(request)).rejects.toThrow()
  })

  it('distinguishes a missing release from a failed request', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
    await expect(latestStableRelease(request)).resolves.toBeNull()
    await expect(latestStableRelease(request)).rejects.toThrow('HTTP 429')
  })

  it('compares versions numerically and permits moving from a prerelease to its stable version', () => {
    expect(isNewerRelease('1.10.0', '1.9.12')).toBe(true)
    expect(isNewerRelease('1.10.0', '1.10.0-beta.1')).toBe(true)
    expect(isNewerRelease('1.10.0', '1.10.0')).toBe(false)
    expect(isNewerRelease('1.10.0', '1.11.0')).toBe(false)
  })
})

describe('release mirror', () => {
  const stable = { tag: 'v1.10.0', version: '1.10.0', assets: new Set([name]) }
  const official = new URL(`https://github.com/CherryCuteCN/QuickPlay/releases/download/v1.10.0/${name}`)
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

  it('rejects unlisted packages, alternate hosts, and missing checksums', () => {
    expect(() => updateAssetUrl(new URL('unlisted.exe', official), checksum, stable)).toThrow()
    expect(() => updateAssetUrl(new URL(official.pathname, 'https://example.com'), checksum, stable)).toThrow()
    expect(() => updateAssetUrl(official, '', stable)).toThrow()
  })
})
