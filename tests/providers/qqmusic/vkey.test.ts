/**
 * vkey resolution.
 *
 * Two things here are easy to get subtly wrong and impossible to notice at the
 * call site: how the request filenames are built (they depend on `media_mid`,
 * not the song mid), and how responses are matched back to a tier. Pairing by
 * array position would hand back the wrong tier the moment upstream reorders or
 * skips an entry — that is exactly what the filename map exists to prevent.
 */

import { describe, expect, it, vi } from 'vitest'
import { getPlayOptions, getQualities } from '../../../packages/providers/src/qqmusic/api/play'
import type { QQRequestContext } from '../../../packages/providers/src/qqmusic/http'

interface Captured {
  url: string
  body: {
    comm: Record<string, unknown>
    req_0: { module: string, method: string, param: Record<string, unknown> }
  }
}

function context(response: unknown, credential: QQRequestContext['credential'] = null) {
  const captured: Captured[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    captured.push({ url, body: JSON.parse(String(init.body)) })
    return new Response(JSON.stringify(response), { status: 200 })
  }) as unknown as typeof fetch

  return {
    captured,
    ctx: { credential, timeoutMs: 5000, fetchImpl } satisfies QQRequestContext,
  }
}

function musicu(entries: Array<{ filename?: string, purl?: string }>): unknown {
  return {
    req_0: {
      code: 0,
      data: {
        sip: ['http://ws.stream.qqmusic.qq.com/'],
        midurlinfo: entries,
      },
    },
  }
}

describe('getQualities', () => {
  it('builds one filename per tier from the media mid', async () => {
    const { captured, ctx } = context(musicu([]))
    await getQualities(ctx, ['songmid1'], ['flac', '320', '128', 'm4a'], { songmid1: 'mediamid1' })

    const filenames = captured[0]!.body.req_0.param.filename as string[]
    expect(filenames).toEqual([
      'F000mediamid1.flac',
      'M800mediamid1.mp3',
      'M500mediamid1.mp3',
      'C400mediamid1.m4a',
    ])
  })

  it('falls back to the song mid when no media mid is known', async () => {
    const { captured, ctx } = context(musicu([]))
    await getQualities(ctx, ['songmid1'], ['128'])

    expect(captured[0]!.body.req_0.param.filename).toEqual(['M500songmid1.mp3'])
  })

  it('posts to the musicu endpoint with a per-song guid', async () => {
    const { captured, ctx } = context(musicu([]))
    await getQualities(ctx, ['a', 'b'], ['128'])

    expect(captured[0]!.url).toBe('https://u.y.qq.com/cgi-bin/musicu.fcg')
    expect(captured[0]!.body.req_0.module).toBe('vkey.GetVkeyServer')
    expect(captured[0]!.body.req_0.method).toBe('CgiGetVkey')
    expect(captured[0]!.body.req_0.param.songmid).toEqual(['a', 'b', 'a', 'b'].slice(0, 2))
  })

  it('prefixes a bare purl with the advertised sip host', async () => {
    const { ctx } = context(musicu([{ filename: 'M500a.mp3', purl: 'M500a.mp3' }]))
    const [info] = await getQualities(ctx, ['a'], ['128'])

    expect(info?.url).toBe('http://ws.stream.qqmusic.qq.com/M500a.mp3')
  })

  it('keeps an absolute purl as-is', async () => {
    const url = 'https://isure.stream.qqmusic.qq.com/F000a.flac'
    const { ctx } = context(musicu([{ filename: 'F000a.flac', purl: url }]))
    const [info] = await getQualities(ctx, ['a'], ['flac'])

    expect(info?.url).toBe(url)
  })

  it('returns a null url for a tier the account cannot reach', async () => {
    const { ctx } = context(musicu([{ filename: 'F000a.flac', purl: '' }]))
    const [info] = await getQualities(ctx, ['a'], ['flac'])

    expect(info?.url).toBeNull()
  })

  it('matches by filename even when the response is reordered', async () => {
    // Upstream answers worst-first here; position pairing would swap the tiers.
    const { ctx } = context(musicu([
      { filename: 'C400a.m4a', purl: 'C400a.m4a' },
      { filename: 'M800a.mp3', purl: 'M800a.mp3' },
    ]))

    const infos = await getQualities(ctx, ['a'], ['320', 'm4a'])
    const byTier = Object.fromEntries(infos.map(info => [info.quality, info.url]))

    expect(byTier['320']).toContain('M800a.mp3')
    expect(byTier.m4a).toContain('C400a.m4a')
  })

  it('does not shift a tier when upstream skips an entry', async () => {
    // A missing midurlinfo entry must leave that tier empty, not give it the
    // next tier's url.
    const { ctx } = context(musicu([
      { filename: 'M500a.mp3', purl: 'M500a.mp3' },
    ]))

    const infos = await getQualities(ctx, ['a'], ['flac', '128'])
    expect(infos[0]?.quality).toBe('flac')
    expect(infos[0]?.url).toBeNull()
    expect(infos[1]?.url).toContain('M500a.mp3')
  })

  it('makes no request for an empty song or tier list', async () => {
    const { captured, ctx } = context(musicu([]))
    expect(await getQualities(ctx, [], ['128'])).toEqual([])
    expect(await getQualities(ctx, ['a'], [])).toEqual([])
    expect(captured).toHaveLength(0)
  })
})

describe('getPlayOptions', () => {
  it('probes all four tiers in one request, best first', async () => {
    const { captured, ctx } = context(musicu([
      { filename: 'F000m.flac', purl: '' },
      { filename: 'M800m.mp3', purl: 'M800m.mp3' },
      { filename: 'M500m.mp3', purl: 'M500m.mp3' },
      { filename: 'C400m.m4a', purl: 'C400m.m4a' },
    ]))

    const options = await getPlayOptions(ctx, 'a', 'm')

    expect(captured).toHaveLength(1)
    expect(options.map(option => option.quality)).toEqual(['flac', '320', '128', 'm4a'])
    expect(options.find(option => option.quality === 'flac')?.url).toBeNull()
    expect(options.find(option => option.quality === '320')?.url).toContain('M800m.mp3')
  })

  it('surfaces a rejected request as an error', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ req_0: { code: 1000, message: 'not login' } }), { status: 200 })) as unknown as typeof fetch
    const ctx: QQRequestContext = { credential: null, timeoutMs: 5000, fetchImpl }

    await expect(getPlayOptions(ctx, 'a')).rejects.toThrow(/not login/)
  })

  it('does not retry on its own after a failure', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch
    const ctx: QQRequestContext = { credential: null, timeoutMs: 5000, fetchImpl }

    await expect(getPlayOptions(ctx, 'a')).rejects.toThrow(/network down/)
    expect((fetchImpl as unknown as { mock: { calls: unknown[] } }).mock.calls).toHaveLength(1)
  })
})
