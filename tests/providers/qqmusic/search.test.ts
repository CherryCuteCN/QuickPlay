/**
 * Keyword search.
 *
 * Two regressions are pinned here, both of which used to reach the UI as
 * "search failed" with no clue why:
 *
 * - The module called the retired `client_search_cp` fcgi endpoint, which now
 *   answers HTTP 500 with an empty body — the failure surfaced as a bare
 *   `SyntaxError` from `JSON.parse`, several frames away from the request.
 * - The desktop search envelope fills only one tab per call, so asking for a
 *   singer with the desktop `comm` returned an empty list. The mobile web
 *   envelope returns whichever tab `search_type` names.
 */
import { describe, expect, it } from 'vitest'
import { search, searchSongs } from '../../../packages/providers/src/qqmusic/api/search'
import type { QQRequestContext } from '../../../packages/providers/src/qqmusic/http'

interface Captured {
  url: string
  body: {
    comm: Record<string, unknown>
    req_0: { module: string, method: string, param: Record<string, unknown> }
  }
}

/** One entry per tab, shaped like the real payloads (trimmed to what the code reads). */
const TAB_ENTRIES: Record<string, unknown> = {
  song: {
    mid: '0039MnYb0qxYhV',
    name: '晴天',
    interval: 269,
    singer: [{ mid: '0025NhlN2yWrP4', name: '周杰伦' }],
    album: { mid: '000MkMni19ClKG', name: '叶惠美' },
    pay: { pay_play: 1 },
  },
  singer: {
    singerMID: '0025NhlN2yWrP4',
    singerName: '周杰伦',
    singerPic: 'http://y.gtimg.cn/music/photo_new/T001R150x150M0000025NhlN2yWrP4_11.jpg',
    songNum: 1012,
    albumNum: 43,
  },
  album: {
    albumMID: '0041WVfh2vtlJE',
    albumName: '太阳之子',
    albumPic: 'http://y.gtimg.cn/music/photo_new/T002R180x180M0000041WVfh2vtlJE_1.jpg',
    song_count: 13,
    singer_list: [{ mid: '0025NhlN2yWrP4', name: '周杰伦' }],
  },
  songlist: {
    dissid: '7039749142',
    dissname: '百听不厌的周杰伦',
    imgurl: 'http://qpic.y.qq.com/music_cover/cover.jpg',
    creator: { name: '今晚月色很美' },
    song_count: 99,
    listennum: 420_484_516,
  },
  mv: {
    mv_id: 2_477_005,
    mv_name: '湘女多情',
    mv_pic_url: 'http://y.gtimg.cn/music/photo_new/T015R640x360M101002uxqPO0gblv6.jpg',
    duration: 238,
    singer_list: [{ mid: '0025NhlN2yWrP4', name: '周杰伦' }],
  },
}

/** Answers with the tab the request asked for, so a wrong tab id reads as empty. */
function context(overrides: { sum?: number, entries?: unknown[] } = {}) {
  const captured: Captured[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Captured['body']
    captured.push({ url, body })
    const searchType = body.req_0.param.search_type as number
    const key = ['song', 'singer', 'album', 'songlist', 'mv'][searchType] ?? ''
    const entries = overrides.entries ?? (key ? [TAB_ENTRIES[key]] : [])
    return new Response(JSON.stringify({
      req_0: {
        code: 0,
        data: {
          meta: { sum: overrides.sum ?? entries.length, estimate_sum: 65_220 },
          body: { [key]: { list: entries } },
        },
      },
    }), { status: 200 })
  }) as unknown as typeof fetch

  return {
    captured,
    ctx: { credential: null, timeoutMs: 5000, fetchImpl } satisfies QQRequestContext,
  }
}

describe('search request', () => {
  it('asks the desktop search module on musicu, not the retired fcgi endpoint', async () => {
    const { captured, ctx } = context()

    await search(ctx, '周杰伦', 'song')

    expect(captured).toHaveLength(1)
    expect(captured[0]!.url).toBe('https://u.y.qq.com/cgi-bin/musicu.fcg')
    expect(captured[0]!.body.req_0.module).toBe('music.search.SearchCgiService')
    expect(captured[0]!.body.req_0.method).toBe('DoSearchForQQMusicDesktop')
  })

  it('sends the mobile web envelope, which is the one that fills a tab', async () => {
    // The desktop envelope (`ct: 24`, `platform: yqq.json`) answers with an
    // empty list for every tab, which is why singers "stopped working".
    const { captured, ctx } = context()

    await search(ctx, '周杰伦', 'song')

    expect(captured[0]!.body.comm.ct).toBe(23)
    expect(captured[0]!.body.comm.platform).toBe('h5')
  })

  it('forwards the keyword with paging', async () => {
    const { captured, ctx } = context()

    await search(ctx, '稻香', 'song', { page: 3, limit: 20 })

    expect(captured[0]!.body.req_0.param).toMatchObject({
      query: '稻香',
      page_num: 3,
      num_per_page: 20,
    })
  })
})

describe('search tabs', () => {
  it('reads the song tab', async () => {
    const result = await search(context().ctx, '周杰伦', 'song')

    expect(result.items[0]?.song?.name).toBe('晴天')
    expect(result.items[0]?.song?.singers[0]?.name).toBe('周杰伦')
  })

  it('reads the singer tab', async () => {
    const result = await search(context().ctx, '周杰伦', 'singer')

    expect(result.items[0]?.singer).toMatchObject({ mid: '0025NhlN2yWrP4', name: '周杰伦', songCount: 1012 })
  })

  it('reads the album tab', async () => {
    const result = await search(context().ctx, '周杰伦', 'album')

    expect(result.items[0]?.album).toMatchObject({ mid: '0041WVfh2vtlJE', name: '太阳之子', songCount: 13 })
  })

  it('reads the playlist tab, whose payload sits under `songlist`', async () => {
    const result = await search(context().ctx, '周杰伦', 'playlist')

    expect(result.items[0]?.playlist).toMatchObject({
      disstid: 7_039_749_142,
      name: '百听不厌的周杰伦',
      creatorName: '今晚月色很美',
      listenCount: 420_484_516,
    })
  })

  it('reads the mv tab', async () => {
    const result = await search(context().ctx, '周杰伦', 'mv')

    expect(result.items[0]?.mv).toMatchObject({ id: 2_477_005, name: '湘女多情', duration: 238 })
  })
})

describe('search total', () => {
  it('reports the tab count, not the platform estimate', async () => {
    // `estimate_sum` is a loose guess an order of magnitude too large; paging the
    // UI on it promises pages that come back empty.
    const { ctx } = context({ sum: 75 })

    const result = await search(ctx, '周杰伦', 'singer')

    expect(result.total).toBe(75)
  })

  it('reports no results for a keyword nothing matches', async () => {
    const { ctx } = context({ sum: 0, entries: [] })

    const result = await search(ctx, 'zzzzqqqqxxxx', 'song')

    expect(result.total).toBe(0)
    expect(result.items).toEqual([])
  })
})

describe('searchSongs', () => {
  it('keeps only the song hits', async () => {
    const { ctx } = context()

    const { total, songs } = await searchSongs(ctx, '周杰伦')

    expect(total).toBe(1)
    expect(songs.map(song => song.mid)).toEqual(['0039MnYb0qxYhV'])
  })
})
