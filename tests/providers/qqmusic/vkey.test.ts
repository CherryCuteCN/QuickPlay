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

function context(
  response: unknown | ((body: Captured['body']) => unknown),
  credential: QQRequestContext['credential'] = null,
) {
  const captured: Captured[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Captured['body']
    captured.push({ url, body })
    const payload = typeof response === 'function' ? response(body) : response
    return new Response(JSON.stringify(payload), { status: 200 })
  }) as unknown as typeof fetch

  return {
    captured,
    ctx: { credential, timeoutMs: 5000, fetchImpl } satisfies QQRequestContext,
  }
}

/**
 * A response that echoes whatever filenames were asked for.
 *
 * The two channels build filenames differently, so a fixed fixture would only
 * ever match one of them — and a fixture that matches the *fallback* channel
 * makes a passing test look like the primary channel worked.
 */
function echoMusicu(signed: (filename: string) => boolean): (body: Captured['body']) => unknown {
  return body => musicu(
    (body.req_0.param.filename as string[]).map(filename => ({
      filename,
      purl: signed(filename) ? filename : '',
    })),
  )
}

function musicu(entries: Array<{ filename?: string, purl?: string, result?: number, size?: number }>): unknown {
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
  it('repeats the media mid the way QQ filenames are built', async () => {
    const { captured, ctx } = context(musicu([]))
    await getQualities(ctx, ['songmid1'], ['flac', '320', '128', 'm4a'], { songmid1: 'mediamid1' })

    const filenames = captured[0]!.body.req_0.param.filename as string[]
    // `<prefix><media mid><media mid><ext>` is the documented formula; a single
    // mid silently comes back unsigned, which reads as "your plan can't".
    expect(filenames).toEqual([
      'F000mediamid1mediamid1.flac',
      'M800mediamid1mediamid1.mp3',
      'M500mediamid1mediamid1.mp3',
      'C400mediamid1mediamid1.m4a',
    ])
  })

  it('falls back to the song mid when no media mid is known', async () => {
    const { captured, ctx } = context(musicu([]))
    await getQualities(ctx, ['songmid1'], ['128'])

    expect(captured[0]!.body.req_0.param.filename).toEqual(['M500songmid1songmid1.mp3'])
  })

  it('posts to the musicu endpoint through the client channel first', async () => {
    const { captured, ctx } = context(musicu([]))
    await getQualities(ctx, ['a', 'b'], ['128'])

    expect(captured[0]!.url).toBe('https://u.y.qq.com/cgi-bin/musicu.fcg')
    // The client channel is the only one that signs the super-member tiers.
    expect(captured[0]!.body.req_0.module).toBe('music.vkey.GetVkey')
    expect(captured[0]!.body.req_0.method).toBe('UrlGetVkey')
    expect(captured[0]!.body.req_0.param.songmid).toEqual(['a', 'b'])
    // `ctx=0` is required or the extended tiers come back unsigned.
    expect(captured[0]!.body.req_0.param.ctx).toBe(0)
  })

  it('falls back to the legacy channel when the client one is rejected', async () => {
    const modules: string[] = []
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { req_0: { module: string } }
      modules.push(body.req_0.module)
      if (body.req_0.module === 'music.vkey.GetVkey')
        return new Response(JSON.stringify({ req_0: { code: 1000, message: 'not login' } }), { status: 200 })
      return new Response(JSON.stringify(musicu([{ filename: 'M500a.mp3', purl: 'M500a.mp3' }])), { status: 200 })
    }) as unknown as typeof fetch
    const ctx: QQRequestContext = { credential: null, timeoutMs: 5000, fetchImpl }

    const [info] = await getQualities(ctx, ['a'], ['128'])

    expect(modules).toEqual(['music.vkey.GetVkey', 'vkey.GetVkeyServer'])
    expect(info?.url).toContain('M500a.mp3')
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
  it('checks the authenticated legacy channel for a paid tier after the client signs standard', async () => {
    const { captured, ctx } = context((body: Captured['body']) => {
      const client = body.req_0.module === 'music.vkey.GetVkey'
      return musicu((body.req_0.param.filename as string[]).map((filename) => {
        const allowed = (client && filename.startsWith('M500')) || (!client && filename.startsWith('F000'))
        return { filename, purl: filename, result: allowed ? 0 : 104003 }
      }))
    }, { uin: '42', musickey: 'test-session' })

    const options = await getPlayOptions(ctx, 'a', 'm')

    expect(captured[1]?.body.req_0.param).toMatchObject({ uin: '42', filename: ['F000m.flac', 'M800m.mp3'] })
    expect(options.find(option => option.quality === '128')?.url).toContain('M500mm.mp3')
    expect(options.find(option => option.quality === 'flac')?.url).toContain('F000m.flac')
    expect(options.find(option => option.quality === '320')?.url).toBeNull()
    expect(options.find(option => option.quality === 'master')?.url).toBeNull()
  })

  it('probes the whole ladder in one request, best first', async () => {
    // Only the lossy rungs are signed here: the account has no paid plan, which
    // is exactly the case the extended tiers used to vanish in.
    const { captured, ctx } = context(echoMusicu(name => /^[MC]/.test(name)))

    const options = await getPlayOptions(ctx, 'a', 'm')

    expect(captured).toHaveLength(1)
    expect(captured[0]!.body.req_0.module).toBe('music.vkey.GetVkey')
    expect(options.map(option => option.quality))
      .toEqual(['master', 'atmos', 'hires', 'flac', '320', '128', 'm4a'])
    expect(options.find(option => option.quality === 'flac')?.url).toBeNull()
    expect(options.find(option => option.quality === '320')?.url).toContain('M800mm.mp3')
  })

  it('carries the upstream authorization code for each tier', async () => {
    // 104003 is QQ saying the account lacks the plan; a locked row needs that
    // to stay distinguishable from "this master has no such file".
    const { ctx } = context((body: Captured['body']) => {
      const filenames = body.req_0.param.filename as string[]
      return musicu(filenames.map(filename => ({
        filename,
        purl: filename.startsWith('M500') ? filename : '',
        result: filename.startsWith('M500') ? 0 : 104003,
      })))
    })

    const options = await getPlayOptions(ctx, 'a')

    expect(options.find(option => option.quality === 'master')?.result).toBe(104003)
    expect(options.find(option => option.quality === '128')?.result).toBe(0)
  })

  it('surfaces a rejected request as an error', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ req_0: { code: 1000, message: 'not login' } }), { status: 200 })) as unknown as typeof fetch
    const ctx: QQRequestContext = { credential: null, timeoutMs: 5000, fetchImpl }

    await expect(getPlayOptions(ctx, 'a')).rejects.toThrow(/not login/)
  })

  it('tries each channel at most once before failing', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch
    const ctx: QQRequestContext = { credential: null, timeoutMs: 5000, fetchImpl }

    await expect(getPlayOptions(ctx, 'a')).rejects.toThrow(/network down/)
    // One client-channel attempt plus one legacy fallback — never a retry loop.
    expect((fetchImpl as unknown as { mock: { calls: unknown[] } }).mock.calls).toHaveLength(2)
  })
})
