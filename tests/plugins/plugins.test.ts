import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PluginStore, parseManifest, type MusicPluginManifest } from '@quickplay/plugins/host'
import { pluginStream, servePluginAudio } from '../../electron/modules/plugins/audio'
import { pluginAudioHeaders, validRange } from '../../packages/plugins/src/audio'
import { MANIFEST_LIMIT } from '../../packages/plugins/src/manifest'
import { isPublicAddress } from '../../packages/plugins/src/network'
import { parseProviderLyrics, parseProviderSearch, providerUrl } from '../../packages/plugins/src/provider'

const raw = {
  apiVersion: 1,
  id: 'plugin-demo',
  name: 'Demo',
  version: '1.0.0',
  capabilities: {
    musicProvider: { origin: 'https://music.example.com', search: '/v1/search', audio: '/v1/audio', quality: 'standard', lyrics: '/v1/lyrics' },
  },
}
const manifest = parseManifest(raw) as MusicPluginManifest
const directories: string[] = []

function fixture() {
  const temporary = mkdtempSync(join(tmpdir(), 'quickplay-plugin-'))
  directories.push(temporary)
  const root = join(temporary, 'plugins')
  const file = join(temporary, 'demo.quickplay-plugin.json')
  writeFileSync(file, JSON.stringify(raw))
  return { root, file }
}

afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true })
})

describe('plugin packages', () => {
  it('accepts the versioned manifest and rejects executable or unexpected capabilities', () => {
    expect(manifest.id).toBe('plugin-demo')
    expect(parseManifest({ ...raw, apiVersion: 2 })).toBeNull()
    expect(parseManifest({ ...raw, script: 'run.js' })).toBeNull()
    expect(parseManifest({ ...raw, id: 'qqmusic' })).toBeNull()
    expect(parseManifest({ ...raw, id: 'plugin-../other' })).toBeNull()
    expect(parseManifest({ ...raw, capabilities: { ...raw.capabilities, room: {} } })).toBeNull()
  })

  it.each([
    'http://music.example.com', 'https://music.example.com:444', 'https://music.example.com/path',
    'https://user@music.example.com', 'https://127.1', 'https://[::1]', 'https://music.localhost',
  ])('rejects origin %s', (origin) => {
    expect(parseManifest({ ...raw, capabilities: { musicProvider: { ...raw.capabilities.musicProvider, origin } } })).toBeNull()
  })

  it.each(['//other.example.com/v1', '/v1/..', '/v1/%2F', '/v1/search?q=x', '/v1\\other'])('rejects endpoint %s', (search) => {
    expect(parseManifest({ ...raw, capabilities: { musicProvider: { ...raw.capabilities.musicProvider, search } } })).toBeNull()
  })

  it('persists installed plugins disabled and revokes active network access on disable and removal', async () => {
    const { root, file } = fixture()
    const store = new PluginStore(root)
    expect(store.install(file)).toMatchObject({ status: 'ok', plugins: [{ enabled: false }] })
    expect(store.install(file)).toEqual({ status: 'duplicate' })
    expect(store.active(manifest.id)).toBeNull()
    expect(store.setEnabled(manifest.id, true)).toMatchObject({ status: 'ok', plugins: [{ enabled: true }] })

    const restored = new PluginStore(root)
    const active = restored.activeMusic(manifest.id)!
    const stream = pluginStream(active, 'A12')!
    expect(stream.url).toMatch(/^app:\/\/plugin-audio\/[a-f0-9]{48}$/)
    expect(pluginStream(active, 'A12')?.url).toBe(stream.url)
    expect(pluginStream(active, '../A12')).toBeNull()

    expect(restored.setEnabled(manifest.id, false)).toMatchObject({ status: 'ok', plugins: [{ enabled: false }] })
    expect(active.signal.aborted).toBe(true)
    expect((await servePluginAudio(new Request(stream.url), new URL(stream.url))).status).toBe(404)
    expect(new PluginStore(root).active(manifest.id)).toBeNull()
    restored.setEnabled(manifest.id, true)
    const enabled = restored.active(manifest.id)!
    expect(restored.remove(manifest.id)).toEqual({ status: 'ok', plugins: [] })
    expect(enabled.signal.aborted).toBe(true)
    expect(new PluginStore(root).list()).toEqual([])
    expect(restored.install(file)).toMatchObject({ status: 'ok' })
  })

  it('rejects oversized and symlinked manifests and ignores symlinked plugin directories', () => {
    const { root, file } = fixture()
    const store = new PluginStore(root)
    const linkedFile = join(root, 'linked.json')
    symlinkSync(file, linkedFile)
    expect(store.install(linkedFile)).toEqual({ status: 'invalid' })
    writeFileSync(file, Buffer.alloc(MANIFEST_LIMIT + 1))
    expect(store.install(file)).toEqual({ status: 'invalid' })

    const outside = join(root, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'plugin.json'), JSON.stringify({ manifest: raw, enabled: true }))
    symlinkSync(outside, join(root, raw.id), 'junction')
    expect(new PluginStore(root).list()).toEqual([])
  })
})

describe('provider boundary', () => {
  it('builds a fixed-origin request and encodes search text only as data', () => {
    const url = providerUrl(manifest, '/v1/search', { q: '歌&limit=999#//localhost', page: '1', limit: '20' })
    expect(url.origin).toBe('https://music.example.com')
    expect(url.pathname).toBe('/v1/search')
    expect(url.searchParams.get('q')).toBe('歌&limit=999#//localhost')
    expect(url.searchParams.get('limit')).toBe('20')
  })

  it('keeps remote data out of provider identity and rejects invalid songs and lyrics', () => {
    const song = { id: 'A12', title: ' Song ', artist: 'Artist', provider: 'qqmusic', cover: 'file:///cover' }
    expect(parseProviderSearch({ items: [song], hasMore: true }, 20)).toEqual({
      hasMore: true,
      total: 0,
      songs: [{ id: 'A12', title: 'Song', artist: 'Artist', album: '', duration: null }],
    })
    expect(() => parseProviderSearch({ items: [song, song], hasMore: true }, 20)).toThrow()
    expect(() => parseProviderSearch({ items: [{ ...song, id: 'A/12' }], hasMore: false }, 20)).toThrow()
    expect(parseProviderLyrics({ lines: [{ time: 2, text: 'Second' }, { time: 1, text: 'First' }] }, manifest.id, 'A12').lines)
      .toEqual([{ time: 1, text: 'First', translation: null }, { time: 2, text: 'Second', translation: null }])
    expect(parseProviderLyrics({
      lines: [{ time: 1, text: 'おやすみ', translation: 'Good night', romanization: ' oyasumi ' }],
    }, manifest.id, 'A12').lines)
      .toEqual([{ time: 1, text: 'おやすみ', translation: 'Good night', romanization: 'oyasumi' }])
    expect(() => parseProviderLyrics({ lines: [{ time: -1, text: 'Invalid' }] }, manifest.id, 'A12')).toThrow()
  })

  it.each(['0.1.2.3', '10.0.1.1', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.31.0.1', '192.168.1.2', '198.19.0.1', '224.0.0.1', '255.255.255.255', '::ffff:127.0.0.1', '::1'])('blocks network address %s', (address) => {
    expect(isPublicAddress(address)).toBe(false)
  })

  it('passes only bounded audio responses and strips upstream headers', () => {
    expect(isPublicAddress('1.1.1.1')).toBe(true)
    const headers = {
      'content-type': 'audio/mpeg',
      'content-length': '100',
      'content-range': 'bytes 100-199/200',
      'set-cookie': ['session=remote'],
      'location': 'https://elsewhere.example.com',
    }
    const valid = pluginAudioHeaders({ statusCode: 206, headers }, 'bytes=100-')
    expect(valid?.get('set-cookie')).toBeNull()
    expect(valid?.get('location')).toBeNull()
    expect(valid?.get('content-range')).toBe(headers['content-range'])
    expect(pluginAudioHeaders({ statusCode: 206, headers }, 'bytes=-100')).not.toBeNull()
    expect(pluginAudioHeaders({ statusCode: 206, headers }, 'bytes=0-')).toBeNull()
    expect(pluginAudioHeaders({ statusCode: 302, headers }, 'bytes=100-')).toBeNull()
    expect(pluginAudioHeaders({ statusCode: 206, headers: { ...headers, 'content-type': 'text/html' } }, 'bytes=100-')).toBeNull()
    expect(pluginAudioHeaders({ statusCode: 200, headers: { ...headers, 'content-length': '999999999' } }, null)).toBeNull()
    expect(validRange('bytes=0-1,4-5')).toBe(false)
    expect(validRange('bytes=7-3')).toBe(false)
  })
})
