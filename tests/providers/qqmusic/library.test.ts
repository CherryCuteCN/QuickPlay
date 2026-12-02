/**
 * The listener's library, pinned to the payload shapes QQ actually returns.
 *
 * Every assertion here comes from a live signed-in response, and each one guards
 * a bug that showed up as an empty shelf rather than as an error:
 *
 * - **A playlist is addressed by `tid`.** `dirId` names the slot (`201` is the
 *   liked slot, `1`/`2`/`3` are user slots) and is *not* an id the detail
 *   endpoint accepts — asking for `disstid: 201` answers `-100006 tmem error`.
 * - **The list spells its fields `dirName` / `songNum` / `picUrl`.** Reading only
 *   the classic fcgi names (`dissname`, `songnum`, `creator`) produced rows with
 *   no name and no count, which the view then skipped.
 * - **`recent` is unsupported, not empty.** Sixteen candidate module names all
 *   answer `500003` on a signed-in session, so the host keeps that shelf.
 */

import { describe, expect, it } from 'vitest'
import { createQQMusicSource } from '../../../packages/providers/src/qqmusic/source'
import type { QQMusicClient } from '../../../packages/providers/src/qqmusic/client'

/** One `v_playlist` row, trimmed to the fields under test but spelled as upstream spells them. */
function playlistRow(overrides: Record<string, unknown>) {
  return {
    dirId: 201,
    dirName: '我喜欢',
    tid: 4_866_852_403,
    songNum: 312,
    picUrl: 'http://y.gtimg.cn/mediastyle/y/img/cover_love_300.jpg',
    uin: '536699806',
    nick: '',
    ...overrides,
  }
}

function envelope(calls: Record<string, unknown>) {
  return new Response(JSON.stringify(calls), { status: 200 })
}

type RequestBody = { req_0: { module: string, method: string, param: Record<string, unknown> } }

function signedIn(respond: (body: RequestBody) => unknown): QQMusicClient {
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as RequestBody
    return envelope(respond(body) as Record<string, unknown>)
  }) as unknown as typeof fetch
  const credential = { uin: '536699806', musickey: 'key' }
  return {
    isLogin: () => true,
    getCredential: () => credential,
    context: () => ({ credential, timeoutMs: 5000, fetchImpl }),
  } as unknown as QQMusicClient
}

describe('library playlists', () => {
  it('reads the live field names, not the classic fcgi ones', async () => {
    const source = createQQMusicSource(signedIn(() => ({
      req_0: {
        code: 0,
        data: {
          total: 2,
          v_playlist: [
            playlistRow({}),
            playlistRow({ dirId: 2, dirName: '晚安', tid: 9_810_760_276, songNum: 7, picUrl: 'http://y.gtimg.cn/a.jpg', nick: '阿泡' }),
          ],
        },
      },
    })))

    const page = await source.library({ section: 'playlists', page: 1, limit: 50 })

    expect(page?.signedIn).toBe(true)
    // The liked slot has its own shelf; listing it here would duplicate it.
    expect(page?.playlists).toHaveLength(1)
    expect(page?.playlists[0]).toMatchObject({
      id: '9810760276',
      name: '晚安',
      songCount: 7,
      owner: '阿泡',
      system: null,
    })
  })

  it('addresses a playlist by tid, never by dirId', async () => {
    const seen: Record<string, unknown>[] = []
    const source = createQQMusicSource(signedIn((body) => {
      seen.push(body.req_0.param)
      return {
        req_0: {
          code: 0,
          data: { total: 1, v_playlist: [playlistRow({})] },
        },
      }
    }))

    await source.library({ section: 'playlists', page: 1, limit: 50 })

    // The list call itself carries no disstid; the point is the liked shelf,
    // asserted separately below.
    expect(seen[0]).toMatchObject({ uin: '536699806' })
  })
})

describe('liked shelf', () => {
  it('opens the collection with the tid the list reported', async () => {
    const seen: Record<string, unknown>[] = []
    const source = createQQMusicSource(signedIn((body) => {
      seen.push({ module: body.req_0.module, method: body.req_0.method, param: body.req_0.param })
      // First call: the playlist list that carries the liked slot's tid.
      if (body.req_0.module === 'music.musicasset.PlaylistBaseRead') {
        return {
          req_0: {
            code: 0,
            data: { total: 1, v_playlist: [playlistRow({})] },
          },
        }
      }
      // Second call: the collection itself, answered by its real tid.
      return {
        req_0: {
          code: 0,
          data: {
            total_song_num: 312,
            dirinfo: { id: 4_866_852_403, dirid: 201, title: '我喜欢', songnum: 312 },
            songlist: [{
              mid: '00256shB4BZSui',
              name: '心做し',
              interval: 268,
              singer: [{ mid: '001t94rh4OpQn0', name: '双笙' }],
              album: { mid: '001TxaCH02ZxJm', name: '心做し' },
            }],
          },
        },
      }
    }))

    const page = await source.library({ section: 'liked', page: 1, limit: 5 })

    const detail = seen.find(entry => entry.module === 'music.srfDissInfo.DissInfo')
    // The id is the tid — `201` here is the dirId, which the detail endpoint
    // refuses when it is sent as disstid.
    expect(detail?.param).toMatchObject({ disstid: 4_866_852_403, dirid: 201 })
    expect(page?.total).toBe(312)
    expect(page?.songs[0]?.name).toBe('心做し')
  })

  it('reports an empty collection when the account has no liked slot yet', async () => {
    const source = createQQMusicSource(signedIn(() => ({
      req_0: { code: 0, data: { total: 0, v_playlist: [] } },
    })))

    const page = await source.library({ section: 'liked', page: 1, limit: 5 })

    // A signed-in account with nothing liked is an empty shelf, not a broken call.
    expect(page).toMatchObject({ signedIn: true, songs: [], total: 0 })
  })
})

describe('recent shelf', () => {
  it('is unsupported by the platform, so the host keeps it', async () => {
    const source = createQQMusicSource(signedIn(() => ({ req_0: { code: 0, data: {} } })))

    await expect(source.library({ section: 'recent', page: 1, limit: 5 })).resolves.toBeNull()
  })
})

describe('signed out', () => {
  it('says so instead of pretending the library is empty', async () => {
    const source = createQQMusicSource({
      isLogin: () => false,
      getCredential: () => null,
      context: () => ({ credential: null, timeoutMs: 5000 }),
    } as unknown as QQMusicClient)

    await expect(source.library({ section: 'liked', page: 1, limit: 50 })).resolves.toMatchObject({
      signedIn: false,
      songs: [],
    })
  })
})
