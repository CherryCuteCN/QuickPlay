import { describe, expect, it } from 'vitest'
import { createMusicApi } from '../../../packages/providers/src'

const singer = { mid: 'Artist1', name: '歌手' }
const album = { albumMid: 'Album1', albumName: '专辑', pmid: 'Album1_2', publishDate: '2020-01-02' }
const track = { mid: 'Song1', name: '歌曲', singer: [singer], interval: 180 }
const trackPage = { totalNum: 3, songList: [{ songInfo: track }] }

function catalogWithPayloads(payloads: Record<string, unknown>) {
  const calls: { method: string, param: Record<string, unknown> }[] = []
  const api = createMusicApi({
    qqmusic: {
      fetchImpl: async (_input, init) => {
        const { req_0: call } = JSON.parse(String(init?.body))
        calls.push(call)
        return Response.json({ req_0: { code: 0, data: payloads[call.method] } })
      },
    },
  })
  return { api, calls }
}

describe('QQ Music catalog', () => {
  it('resolves each artist and the album from a recently played song ID', async () => {
    const guest = { mid: 'Artist2', name: '客席歌手' }
    const { api, calls } = catalogWithPayloads({
      get_song_detail_yqq: {
        track_info: {
          ...track,
          singer: [singer, guest],
          album: { mid: album.albumMid, name: album.albumName },
        },
      },
    })

    await expect(api.call('qqmusic', { action: 'song', id: track.mid })).resolves.toMatchObject({
      artists: [singer, guest].map(entry => ({ provider: 'qqmusic', id: entry.mid, name: entry.name })),
      album: { provider: 'qqmusic', id: album.albumMid, name: album.albumName },
    })
    expect(calls[0]?.param).toMatchObject({ song_mid: track.mid })
  })

  it('returns artist details and pages songs with the upstream num parameter', async () => {
    const { api, calls } = catalogWithPayloads({
      GetSingerDetail: { singer_list: [{
        basic_info: { singer_mid: singer.mid, name: singer.name },
        pic: { pic: 'http://y.gtimg.cn/artist.jpg' },
        ex_info: { desc: '简介' },
      }] },
      GetSingerSongList: trackPage,
    })

    await expect(api.call('qqmusic', { action: 'artist', id: singer.mid })).resolves.toEqual({
      provider: 'qqmusic', id: singer.mid, name: singer.name,
      avatar: 'https://y.gtimg.cn/artist.jpg', introduction: '简介',
    })
    await expect(api.call('qqmusic', { action: 'artistSongs', id: singer.mid, page: 2, limit: 1 })).resolves.toMatchObject({
      provider: 'qqmusic', total: 3, hasMore: true, songs: [{ id: track.mid, name: track.name }],
    })
    expect(calls[1]).toMatchObject({ method: 'GetSingerSongList', param: { singerMid: singer.mid, begin: 1, num: 1 } })
    expect(calls[1]?.param).not.toHaveProperty('number')
  })

  it('pages albums and opens the selected album with its own metadata and tracks', async () => {
    const { api, calls } = catalogWithPayloads({
      GetAlbumList: { total: 2, albumList: [{ ...album, totalNum: 3, singerName: singer.name }] },
      GetAlbumDetail: { basicInfo: { ...album, desc: '专辑简介' }, singer: { singerList: [singer] } },
      GetAlbumSongList: trackPage,
    })

    const page = await api.call('qqmusic', { action: 'artistAlbums', id: singer.mid, page: 2, limit: 1 })
    expect(page).toMatchObject({
      provider: 'qqmusic', total: 2, hasMore: false,
      albums: [{ id: album.albumMid, name: album.albumName, songCount: 3, releaseDate: album.publishDate }],
    })
    const selected = page.albums[0]!
    await expect(api.call(selected.provider, { action: 'album', id: selected.id })).resolves.toMatchObject({
      id: selected.id,
      cover: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000Album1_2.jpg',
      artists: [{ id: singer.mid, name: singer.name }],
      description: '专辑简介',
    })
    await expect(api.call(selected.provider, { action: 'albumSongs', id: selected.id, page: 3, limit: 1 })).resolves.toMatchObject({
      total: 3, hasMore: false, songs: [{ id: track.mid }],
    })
    expect(calls[0]).toMatchObject({ param: { singerMid: singer.mid, begin: 1, num: 1, songNumTag: 1 } })
    expect(calls[2]).toMatchObject({ param: { albumMid: selected.id, begin: 2, num: 1, order: 2 } })
  })
})
