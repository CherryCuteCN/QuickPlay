import { FREE_SUBSCRIPTION } from '../../packages/providers/src/music/account'
import { chorusFromLyrics } from '../../packages/providers/src/music/highlight'
import type { LyricSheet } from '../../packages/providers/src/music/lyric'
import type { LibraryPage, PageQuery, SongPage } from '../../packages/providers/src/music/model'
import type { MusicSource } from '../../packages/providers/src/music/source'
import { cdnUrl, count, idOf, mapAlbum, mapPlaylist, NETEASE, pagination, SEARCH_FIELDS, searchHit, songId, songs, text } from './catalog'
import { createNeteaseRequest, NeteaseApiError, postDesktopNetease, record, records, type NeteaseRequest } from './http'
import { getNeteaseLyrics } from './lyric'
import { getNeteaseProfile, type NeteaseProfile } from './account'
import { hasNeteaseSession, neteaseSessionCookies } from './login'
import { createNeteaseNativePlayer } from './native'
import { neteaseQualities, playNetease } from './play'

export interface NeteaseMusicOptions {
  fetch?: typeof fetch
  cookie?: () => string
  profile?: () => Promise<NeteaseProfile | null>
}

export interface NeteaseMusicSource extends MusicSource {
  lyricSheet(id: string): Promise<LyricSheet>
}

async function songDetails(request: NeteaseRequest, ids: number[]) {
  if (ids.length === 0)
    return []
  const result = await request('v3/song/detail', { c: JSON.stringify(ids.map(id => ({ id }))), ids: JSON.stringify(ids) })
  return songs(result.songs)
}

function sliceSongs(rows: SongPage['songs'], page?: PageQuery): SongPage {
  const { offset, limit } = pagination(page)
  return { provider: NETEASE, songs: rows.slice(offset, offset + limit), total: rows.length, hasMore: offset + limit < rows.length }
}

export function createNeteaseMusicSource(options: NeteaseMusicOptions = {}): NeteaseMusicSource {
  const fetcher = options.fetch ?? fetch
  const request = createNeteaseRequest(fetcher, options.cookie)
  const nativePlayer = createNeteaseNativePlayer(fetcher)
  const profile = options.profile ?? (() => hasNeteaseSession(options.cookie?.() ?? '') ? getNeteaseProfile(request) : Promise.resolve(null))

  function playbackRequests() {
    const session = neteaseSessionCookies(options.cookie?.() ?? '')
    if (!session.MUSIC_U)
      return { web: request }
    const desktop: NeteaseRequest = async (path, data) => {
      const { payload } = await postDesktopNetease(fetcher, path, data, session)
      if (payload.code !== 200)
        throw new NeteaseApiError(count(payload.code) ?? 0)
      return payload
    }
    return { web: request, desktop, native: nativePlayer(session) }
  }
  async function membership() {
    const listener = await profile().catch(() => null)
    return listener?.subscription.membership ?? 'free'
  }

  const lyricSheet = (id: string) => getNeteaseLyrics(request, songId(id))

  async function playlist(id: string, page?: PageQuery) {
    const { limit, offset } = pagination(page)
    const payload = await request('v6/playlist/detail', { id: songId(id), n: 0 })
    const playlist = record(payload.playlist)
    const trackIds = records(playlist.trackIds)
    const ids = trackIds.slice(offset, offset + limit).map(row => count(row.id)).filter((id): id is number => id !== null)
    const byId = new Map((await songDetails(request, ids)).map(row => [row.id, row]))
    const mapped = mapPlaylist(playlist)
    return {
      ...mapped,
      songs: ids.map(id => byId.get(String(id))).filter(row => row !== undefined),
      total: mapped.songCount ?? trackIds.length,
      hasMore: offset + limit < trackIds.length,
    }
  }

  return {
    provider: NETEASE,
    async search(query) {
      const { page, limit, offset } = pagination(query)
      const type = query.type ?? 'song'
      const fields = SEARCH_FIELDS[type]
      const keyword = query.keyword.trim()
      if (!keyword)
        return { provider: NETEASE, type, keyword, page, limit, total: 0, items: [] }
      const payload = await request('cloudsearch/pc', { s: keyword, type: fields.code, limit, offset, total: true })
      const result = record(payload.result)
      const items = records(result[fields.rows]).map(row => searchHit(type, row)).filter(item => item !== null)
      return { provider: NETEASE, type, keyword, page, limit, total: count(result[fields.total]) ?? 0, items }
    },
    async suggest(keyword) {
      const payload = keyword.trim() ? await request('search/suggest/web', { s: keyword.trim() }) : {}
      const result = record(payload.result)
      const names = (value: unknown) => records(value).map(row => text(row.name)).filter(name => name !== null)
      return { provider: NETEASE, keyword, songs: names(result.songs), artists: names(result.artists) }
    },
    async song(id) {
      try {
        return (await songDetails(request, [songId(id)]))[0] ?? null
      }
      catch (error) {
        if (error instanceof NeteaseApiError && error.code === 404)
          return null
        throw error
      }
    },
    async lyric(id) {
      const { songId, lines } = await lyricSheet(id)
      return { provider: NETEASE, songId, lines }
    },
    lyricSheet,
    playlist,
    async artist(id) {
      const payload = await request('v1/artist/' + songId(id), {})
      const artist = record(payload.artist)
      return {
        provider: NETEASE, id, name: text(artist.name), avatar: cdnUrl(artist.picUrl ?? artist.img1v1Url),
        introduction: text(artist.briefDesc),
      }
    },
    async artistSongs(id, query) {
      const { limit, offset } = pagination(query)
      const payload = await request('v1/artist/songs', {
        id: songId(id), limit, offset, work_type: 1, order: query?.order === 'latest' ? 'time' : 'hot',
      })
      const rows = songs(payload.songs)
      const total = count(payload.total)
      return { provider: NETEASE, songs: rows, total: total ?? offset + rows.length, hasMore: payload.more === true || (total !== null && offset + limit < total) }
    },
    async artistAlbums(id, page) {
      const { limit, offset } = pagination(page)
      const payload = await request('artist/albums/' + songId(id), { limit, offset, total: true })
      const albums = records(payload.hotAlbums).map(mapAlbum).filter(album => album.id && album.name)
      const total = count(record(payload.artist).albumSize)
      return { provider: NETEASE, albums, total: total ?? offset + albums.length, hasMore: payload.more === true || (total !== null && offset + limit < total) }
    },
    async album(id) {
      const payload = await request('v1/album/' + songId(id), {})
      return mapAlbum(record(payload.album))
    },
    async albumSongs(id, page) {
      const payload = await request('v1/album/' + songId(id), {})
      return sliceSongs(songs(payload.songs), page)
    },
    async highlight(id) {
      const { lines } = await lyricSheet(id)
      return { provider: NETEASE, songId: id, highlight: chorusFromLyrics(lines) }
    },
    qualities: id => neteaseQualities(playbackRequests(), id, membership()),
    play: (id, quality) => playNetease(playbackRequests(), id, quality, membership()),
    async account() {
      const listener = await profile()
      return { provider: NETEASE, ...(listener?.subscription ?? FREE_SUBSCRIPTION) }
    },
    async library(query) {
      if (query.section === 'recent')
        return null
      const listener = await profile()
      const empty: LibraryPage = {
        provider: NETEASE, section: query.section, songs: [], playlists: [],
        total: 0, hasMore: false, signedIn: listener !== null,
      }
      if (!listener)
        return empty

      const { limit, offset } = pagination(query)
      const uid = songId(listener.id)
      try {
        if (query.section === 'liked') {
          const user = await request('user/playlist', { uid, limit: 20, offset: 0, includeVideo: false })
          const liked = records(user.playlist).find(row => row.specialType === 5 && idOf(row.userId) === listener.id)
          const id = idOf(liked?.id)
          if (!id)
            return empty
          const result = await playlist(id, query)
          return { ...empty, songs: result.songs, total: result.total, hasMore: result.hasMore }
        }

        const result = await request('user/playlist', { uid, limit, offset, includeVideo: false })
        const rows = records(result.playlist)
        const playlists = rows
          .filter(row => row.specialType !== 5 || idOf(row.userId) !== listener.id)
          .map(mapPlaylist)
          .filter(row => row.id && row.name)
          .map(row => ({ ...row, system: null }))
        const more = result.more === true
        const platformTotal = count(result.total)
        return { ...empty, playlists, total: platformTotal === null ? offset + playlists.length : Math.max(0, platformTotal - 1), hasMore: more }
      }
      catch (error) {
        if (error instanceof NeteaseApiError && [301, 401].includes(error.code))
          return { ...empty, signedIn: false }
        throw error
      }
    },
  }
}

export { getNeteaseProfile, type NeteaseProfile } from './account'
export { createNeteaseLogin, hasNeteaseSession } from './login'
export { createNeteaseRequest } from './http'
