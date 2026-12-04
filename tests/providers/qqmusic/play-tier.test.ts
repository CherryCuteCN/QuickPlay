/**
 * Tier degradation through the shared call surface.
 *
 * `play()` is where a requested level meets what the account can actually
 * reach. The cases that matter are all degradations — a free account asking for
 * lossless, a master that only exists at 320, and a track with nothing playable
 * at all — because those are what a quality badge has to report honestly.
 *
 * The client is real; only `fetch` is stubbed, and it dispatches on the musicu
 * module name so the two-request shape (song detail, then the tier probe) is
 * exercised end to end.
 */

import { describe, expect, it } from 'vitest'
import { QQMusicClient } from '../../../packages/providers/src/qqmusic/client'
import { createQQMusicSource } from '../../../packages/providers/src/qqmusic/source'

interface ModuleCall {
  module: string
  method: string
  param: Record<string, unknown>
}

const SONG_DETAIL = 'music.pf_song_detail_svr'
const TRACK_FILE = 'music.trackInfo.UniformRuleCtrl'
const VKEY = 'vkey.GetVkeyServer'
const VKEY_CLIENT = 'music.vkey.GetVkey'

/** One purl per requested filename, or null when the tier is not reachable. */
function purlFor(filename: string, reachable: ReadonlySet<string>): string {
  const tier = filename.slice(0, 4)
  return reachable.has(tier) ? filename : ''
}

/**
 * A stub that answers every endpoint a resolve touches.
 *
 * The client channel and the legacy channel are both handled: the provider tries
 * the client one first, so a stub that only knows the legacy shape would hide
 * every regression in the primary path.
 */
function stubFetch(
  reachable: ReadonlySet<string>,
  songMid = 'mediamid',
  options: { file?: Record<string, unknown>, clientChannel?: boolean, purchase?: boolean } = {},
) {
  const calls: ModuleCall[] = []
  const clientChannel = options.clientChannel ?? true

  const impl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { req_0: ModuleCall }
    const call = body.req_0
    calls.push(call)

    if (call.module === SONG_DETAIL) {
      return new Response(JSON.stringify({
        req_0: {
          code: 0,
          data: {
            track_info: {
              mid: 'songmid',
              name: 'Track',
              file: { media_mid: songMid },
              ...(options.purchase ? { pay: { pay_play: 1, pay_album: 1 } } : {}),
              singer: [{ mid: 's1', name: 'Singer' }],
            },
          },
        },
      }), { status: 200 })
    }

    if (call.module === TRACK_FILE) {
      if (!options.file)
        return new Response(JSON.stringify({ req_0: { code: -1, message: 'no file table' } }), { status: 200 })
      return new Response(JSON.stringify({
        req_0: {
          code: 0,
          data: { tracks: [{ file: { media_mid: songMid, ...options.file } }] },
        },
      }), { status: 200 })
    }

    if (call.module === VKEY || call.module === VKEY_CLIENT) {
      if (call.module === VKEY_CLIENT && !clientChannel)
        return new Response(JSON.stringify({ req_0: { code: 1000, message: 'not login' } }), { status: 200 })
      const filenames = call.param.filename as string[]
      return new Response(JSON.stringify({
        req_0: {
          code: 0,
          data: {
            sip: ['http://ws.stream.qqmusic.qq.com/'],
            midurlinfo: filenames.map((filename) => {
              const url = purlFor(filename, reachable)
              return options.purchase && call.module === VKEY_CLIENT
                ? { filename, purl: '', wifiurl: url }
                : { filename, purl: options.purchase ? '' : url }
            }),
          },
        },
      }), { status: 200 })
    }

    return new Response(JSON.stringify({ req_0: { code: -1, message: 'unexpected module' } }), { status: 200 })
  }

  return { calls, fetchImpl: impl as unknown as typeof fetch }
}

function source(
  reachable: ReadonlySet<string>,
  songMid?: string,
  options: { file?: Record<string, unknown>, clientChannel?: boolean } = {},
) {
  const stub = stubFetch(reachable, songMid, options)
  const client = new QQMusicClient({ fetchImpl: stub.fetchImpl })
  return { play: createQQMusicSource(client).play, calls: stub.calls }
}

describe('play', () => {
  it('plays a purchase from the authenticated client URL without a subscription', async () => {
    const { fetchImpl } = stubFetch(new Set(['F000']), 'mediamid', { purchase: true })
    const client = new QQMusicClient({ fetchImpl, credential: { uin: '42', musickey: 'test-session' } })
    const source = createQQMusicSource(client)

    await expect(source.qualities('songmid')).resolves.toMatchObject({ accountMembership: 'free', best: 'lossless' })
    await expect(source.play('songmid', 'auto')).resolves.toMatchObject({
      url: 'http://ws.stream.qqmusic.qq.com/F000mediamidmediamid.flac',
      delivered: 'lossless',
      shortfall: null,
    })
  })

  it('serves the requested tier when the account can reach it', async () => {
    const { play } = source(new Set(['F000', 'M800', 'M500', 'C400']))
    const result = await play('songmid', 'lossless')

    expect(result?.quality).toBe('lossless')
    expect(result?.delivered).toBe('lossless')
    expect(result?.deliveredTierId).toBe('flac')
    expect(result?.format).toBe('flac')
    expect(result?.bitrateKbps).toBeNull()
  })

  it('serves Hi-Res, the master and the spatial mix as their own tiers', async () => {
    const { play } = source(new Set(['AI00', 'Q000', 'RS01', 'F000', 'M800', 'M500', 'C400']))

    const hires = await play('songmid', 'hires')
    expect(hires?.delivered).toBe('hires')
    expect(hires?.deliveredTierId).toBe('hires')

    const master = await play('songmid', 'master')
    expect(master?.delivered).toBe('master')
    expect(master?.deliveredTierId).toBe('master')

    const atmos = await play('songmid', 'atmos')
    expect(atmos?.delivered).toBe('atmos')
    expect(atmos?.deliveredTierId).toBe('atmos')
  })

  it('degrades a green-diamond account from the master down to SQ', async () => {
    // 320 and FLAC need the green diamond; the three above it need the
    // super-member plan. A master request must land on SQ, not skip to 320.
    const { play } = source(new Set(['F000', 'M800', 'M500', 'C400']))
    const result = await play('songmid', 'master')

    expect(result?.quality).toBe('master')
    expect(result?.delivered).toBe('lossless')
    expect(result?.deliveredTierId).toBe('flac')
  })

  it('falls back to the legacy channel for an anonymous account', async () => {
    // Without a credential the client channel refuses; the base rungs still play.
    const { play, calls } = source(new Set(['M500', 'C400']), undefined, { clientChannel: false })
    const result = await play('songmid', 'standard')

    expect(result?.delivered).toBe('standard')
    expect(calls.some(call => call.module === VKEY)).toBe(true)
  })

  it('reads the declared sizes from the file table, not only song detail', async () => {
    // song detail carries no modern-quality slots; the file table has them.
    const { play } = source(new Set(['M500']), undefined, {
      file: { size_new: [90_000_000, 50_000_000], size_hires: 60_000_000 },
    })
    const result = await play('songmid', 'standard')

    const master = result?.tiers.find(tier => tier.id === 'master')
    expect(master?.available).toBe(true)
    expect(master?.membership).toBe('svip')
    expect(result?.tiers.find(tier => tier.id === 'hires')?.available).toBe(true)
  })

  it('degrades a free account from lossless to the best lossy tier', async () => {
    const { play } = source(new Set(['M800', 'M500', 'C400']))
    const result = await play('songmid', 'lossless')

    expect(result?.quality).toBe('lossless')
    expect(result?.delivered).toBe('high')
    expect(result?.bitrateKbps).toBe(320)
    expect(result?.format).toBe('mp3')
  })

  it('degrades through several rungs to the only one left', async () => {
    const { play } = source(new Set(['C400']))
    const result = await play('songmid', 'lossless')

    expect(result?.delivered).toBe('low')
    expect(result?.bitrateKbps).toBe(96)
  })

  it('climbs up when the requested rung does not exist', async () => {
    // A master that only has 320 must still return audio for a "low" request
    // rather than failing.
    const { play } = source(new Set(['M800']))
    const result = await play('songmid', 'low')

    expect(result?.quality).toBe('low')
    expect(result?.delivered).toBe('high')
  })

  it('reports every reachable level best first', async () => {
    const { play } = source(new Set(['M500', 'C400']))
    const result = await play('songmid', 'standard')

    expect(result?.available).toEqual(['standard', 'low'])
  })

  it('returns null when no tier is playable', async () => {
    const { play } = source(new Set())
    expect(await play('songmid', 'standard')).toBeNull()
  })

  it('builds the tier filenames from the media mid', async () => {
    const { play, calls } = source(new Set(['M500']), 'themediamid')
    await play('songmid', 'standard')

    // The primary channel repeats the media mid; either channel's filenames must
    // carry the media mid rather than the song mid.
    const vkey = calls.find(call => call.module === VKEY_CLIENT) ?? calls.find(call => call.module === VKEY)
    const filenames = vkey?.param.filename as string[]
    expect(filenames.some(name => name.startsWith('M500themediamid'))).toBe(true)
    expect(filenames.every(name => name.includes('themediamid'))).toBe(true)
  })

  it('survives a failed song detail and still probes tiers', async () => {
    // The detail call only supplies `media_mid`; without it the song mid is the
    // fallback, and playback should still be attempted.
    const calls: ModuleCall[] = []
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { req_0: ModuleCall }
      calls.push(body.req_0)
      if (body.req_0.module === SONG_DETAIL)
        throw new Error('detail unavailable')
      return new Response(JSON.stringify({
        req_0: {
          code: 0,
          data: { sip: ['http://h/'], midurlinfo: [{ filename: 'M500songmid.mp3', purl: 'M500songmid.mp3' }] },
        },
      }), { status: 200 })
    }) as unknown as typeof fetch

    const play = createQQMusicSource(new QQMusicClient({ fetchImpl })).play
    const result = await play('songmid', 'standard')

    expect(result?.delivered).toBe('standard')
  })
})
