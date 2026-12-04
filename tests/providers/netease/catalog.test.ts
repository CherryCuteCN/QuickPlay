import { describe, expect, it, vi } from 'vitest'
import { createMusicApi } from '../../../packages/providers/src'
import { createNeteaseMusicSource } from '../../../packages/providers/src/netease/source'

const song = {
  id: 123,
  name: 'Song',
  ar: [{ id: 234, name: 'Artist' }],
  al: { id: 345, name: 'Album', picUrl: 'http://p1.music.126.net/art.jpg' },
  dt: 210000,
  fee: 1,
}

function fixture(routes: Record<string, object>) {
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input))
    expect(url.origin).toBe('https://music.163.com')
    const response = routes[url.pathname]
    if (!response)
      throw new Error(`Unexpected request for ${url.pathname}`)
    return Response.json({ code: 200, ...response })
  })
  return { fetch: fetcher }
}

describe('NetEase Cloud Music', () => {
  it('searches the verified original endpoint and keeps catalog IDs, covers and durations', async () => {
    const upstream = fixture({
      '/weapi/cloudsearch/pc': { result: { songs: [song, {}], songCount: 61 } },
    })
    const api = createMusicApi({ netease: createNeteaseMusicSource(upstream) })
    await expect(api.call('netease', { action: 'search', keyword: 'Song', page: 2, limit: 20 })).resolves.toEqual({
      provider: 'netease',
      type: 'song',
      keyword: 'Song',
      page: 2,
      limit: 20,
      total: 61,
      items: [{
        provider: 'netease',
        type: 'song',
        song: {
          provider: 'netease',
          id: '123',
          name: 'Song',
          artists: [{ provider: 'netease', id: '234', name: 'Artist' }],
          album: { provider: 'netease', id: '345', name: 'Album', cover: 'https://p1.music.126.net/art.jpg' },
          duration: 210,
          membership: 'vip',
          highlight: null,
        },
      }],
    })
    const init = upstream.fetch.mock.calls[0]![1]
    expect(init?.method).toBe('POST')
    expect(init?.body).toBeInstanceOf(URLSearchParams)
    const body = init!.body as URLSearchParams
    expect(body.get('encSecKey')).toMatch(/^[a-f0-9]{256}$/)
    expect(body.get('params')).toBeTruthy()
  })

  it('preserves playlist order when details arrive out of order and exposes another page', async () => {
    const upstream = fixture({
      '/weapi/v6/playlist/detail': {
        playlist: { id: 42, name: 'Playlist', trackCount: 3, trackIds: [{ id: 123 }, { id: 456 }, { id: 789 }] },
      },
      '/weapi/v3/song/detail': { songs: [{ ...song, id: 456 }, song] },
    })
    const source = createNeteaseMusicSource(upstream)
    await expect(source.playlist('42', { limit: 2 })).resolves.toMatchObject({
      songs: [{ id: '123' }, { id: '456' }],
      total: 3,
      hasMore: true,
    })
  })

  it('pairs translated and romanized lines with the original lyric', async () => {
    const source = createNeteaseMusicSource(fixture({
      '/weapi/song/lyric': {
        lrc: { lyric: '[00:03.01]原文' },
        tlyric: { lyric: '[00:03.00]Translation' },
        romalrc: { lyric: '[00:03.05]yuán wén' },
      },
    }))
    await expect(source.lyricSheet('123')).resolves.toMatchObject({
      provider: 'netease',
      lines: [{ time: 3.01, text: '原文', translation: 'Translation', romanization: 'yuán wén' }],
    })
  })

  it('reports the returned playback quality and rejects trial or foreign URLs', async () => {
    const stream = { id: 123, code: 200, url: 'http://m10.music.126.net/song.mp3', br: 320000, type: 'mp3', level: 'exhigh' }
    const source = createNeteaseMusicSource(fixture({
      '/weapi/song/enhance/player/url/v1': { data: [stream] },
    }))
    await expect(source.play('123', 'lossless')).resolves.toMatchObject({
      quality: 'lossless',
      target: 'lossless',
      delivered: 'high',
      url: 'https://m10.music.126.net/song.mp3',
      available: ['high'],
    })

    for (const denied of [{ ...stream, freeTrialInfo: { start: 0, end: 30 } }, { ...stream, url: 'https://m10.music.126.net.example.com/song.mp3' }]) {
      const guarded = createNeteaseMusicSource(fixture({
        '/weapi/song/enhance/player/url/v1': { data: [denied] },
        '/weapi/song/enhance/player/url': { data: [denied] },
      }))
      await expect(guarded.play('123')).resolves.toBeNull()
    }
  })
})
