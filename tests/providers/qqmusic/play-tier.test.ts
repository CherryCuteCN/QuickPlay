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
const VKEY = 'vkey.GetVkeyServer'

/** One purl per requested filename, or null when the tier is not reachable. */
function purlFor(filename: string, reachable: ReadonlySet<string>): string {
  const tier = filename.slice(0, 4)
  return reachable.has(tier) ? filename : ''
}

function stubFetch(reachable: ReadonlySet<string>, songMid = 'mediamid') {
  const calls: ModuleCall[] = []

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
              singer: [{ mid: 's1', name: 'Singer' }],
            },
          },
        },
      }), { status: 200 })
    }

    if (call.module === VKEY) {
      const filenames = call.param.filename as string[]
      return new Response(JSON.stringify({
        req_0: {
          code: 0,
          data: {
            sip: ['http://ws.stream.qqmusic.qq.com/'],
            midurlinfo: filenames.map(filename => ({
              filename,
              purl: purlFor(filename, reachable),
            })),
          },
        },
      }), { status: 200 })
    }

    return new Response(JSON.stringify({ req_0: { code: -1, message: 'unexpected module' } }), { status: 200 })
  }

  return { calls, fetchImpl: impl as unknown as typeof fetch }
}

function source(reachable: ReadonlySet<string>, songMid?: string) {
  const stub = stubFetch(reachable, songMid)
  const client = new QQMusicClient({ fetchImpl: stub.fetchImpl })
  return { play: createQQMusicSource(client).play, calls: stub.calls }
}

describe('play', () => {
  it('serves the requested tier when the account can reach it', async () => {
    const { play } = source(new Set(['F000', 'M800', 'M500', 'C400']))
    const result = await play('songmid', 'lossless')

    expect(result?.quality).toBe('lossless')
    expect(result?.delivered).toBe('lossless')
    expect(result?.format).toBe('flac')
    expect(result?.bitrateKbps).toBeNull()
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

    const vkey = calls.find(call => call.module === VKEY)
    const filenames = vkey?.param.filename as string[]
    expect(filenames).toContain('M500themediamid.mp3')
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
