import { isPluginId } from '@quickplay/plugins'
import { searchPlugin } from '@quickplay/plugins/host'
import { createMusicApi, providerIds, QQMusicClient, type SearchHit as MusicHit } from '@quickplay/providers'
import {
  isSearchKind,
  type CatalogRequest,
  type SearchHit,
  type SearchKind,
  type SearchPage,
  type SearchRequest,
} from '../../../shared/search.js'
import { SEARCH_CATALOG, SEARCH_COMPOSING, SEARCH_DISMISS, SEARCH_QUERY, SEARCH_RESIZE } from './contract.js'
import { handleDesktopRequest, onDesktopMessage } from '../host/ipc.js'
import { neteaseSource } from '../providers/netease/session.js'
import { logger } from '../log/index.js'
import { pluginStore } from '../plugins/main.js'
import { concealSearchWindow, isSearchContents, resizeSearchWindow, setSearchImeComposing } from '../windows/search.js'
import { heldWindow } from '../windows/registry.js'

const log = logger('search')

const PAGE_SIZE = 20
const MAX_PAGE = 40
const KEYWORD_LIMIT = 80

let installed = false
function blank(kind: SearchKind = 'song'): SearchPage {
  return { kind, page: 1, total: 0, hasMore: false, items: [] }
}

function albumCover(mid: string | undefined): string | null {
  if (!mid || !/^[0-9A-Za-z]+$/.test(mid))
    return null
  return `https://y.gtimg.cn/music/photo_new/T002R300x300M000${mid}.jpg`
}

function coverUrl(value: string | null | undefined): string | null {
  if (!value)
    return null
  const trimmed = value.trim()
  const absolute = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed
  if (!/^https?:\/\//i.test(absolute))
    return null
  return absolute.replace(/^http:\/\//i, 'https://')
}

function finite(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    return null
  return Math.round(value)
}

function people(entries: { name: string }[]): string | null {
  const names = entries.map(entry => entry.name.trim()).filter(name => name.length > 0)
  return names.length > 0 ? names.join(' / ') : null
}

function join(parts: Array<string | null>, separator: string): string | null {
  const text = parts.filter((part): part is string => part !== null && part.length > 0).join(separator)
  return text.length > 0 ? text : null
}

function cleanKeyword(value: unknown): string | null {
  if (typeof value !== 'string')
    return null
  const keyword = value.replace(/\p{Cc}/gu, ' ').trim().replace(/\s+/g, ' ')
  if (!keyword)
    return null
  return keyword.slice(0, KEYWORD_LIMIT)
}

function parseRequest(raw: unknown): SearchRequest | null {
  if (!raw || typeof raw !== 'object')
    return null
  const body = raw as { keyword?: unknown, kind?: unknown, page?: unknown, provider?: unknown }
  const keyword = cleanKeyword(body.keyword)
  if (!keyword || !isSearchKind(body.kind))
    return null
  if (typeof body.page !== 'number' || !Number.isInteger(body.page) || body.page < 1 || body.page > MAX_PAGE)
    return null
  const { provider } = body
  if (provider !== undefined && provider !== 'qqmusic' && provider !== 'netease' && !isPluginId(provider))
    return null
  return { keyword, kind: body.kind, page: body.page, provider }
}

function parseCatalogRequest(raw: unknown): CatalogRequest | null {
  if (!raw || typeof raw !== 'object')
    return null
  const { action, id, page } = raw as Record<string, unknown>
  if (typeof id !== 'string' || !/^[0-9A-Za-z]{1,128}$/.test(id))
    return null
  if (action === 'artist' || action === 'album' || action === 'song')
    return { action, id }
  if (action !== 'artistSongs' && action !== 'artistAlbums' && action !== 'albumSongs' && action !== 'playlist')
    return null
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1 || !Number.isSafeInteger(page * PAGE_SIZE))
    return null
  return { action, id, page, limit: PAGE_SIZE }
}

function morePages(page: number, total: number, count: number): boolean {
  if (count === 0 || page >= MAX_PAGE)
    return false
  if (total > page * PAGE_SIZE)
    return true
  // A missing total still means another batch when this one came back full.
  return total <= 0 && count >= PAGE_SIZE
}

function mapHit(item: MusicHit): SearchHit | null {
  const provider = item.provider
  switch (item.type) {
    case 'song': {
      const song = item.song
      if (!song.id || !song.name)
        return null
      const artist = people(song.artists)
      const album = song.album?.name ?? null
      return {
        id: song.id,
        kind: 'song',
        title: song.name,
        subtitle: join([artist, album], ' · '),
        songArtist: artist ?? '',
        songAlbum: album ?? '',
        duration: finite(song.duration),
        songCount: null,
        albumCount: null,
        playCount: null,
        membership: song.membership,
        cover: song.album?.cover ?? (provider === 'qqmusic' ? albumCover(song.album?.id) : null),
        provider,
      }
    }
    case 'artist': {
      const artist = item.artist
      if (!artist.id || !artist.name)
        return null
      return {
        id: artist.id,
        kind: 'artist',
        title: artist.name,
        subtitle: null,
        duration: null,
        songCount: finite(artist.songCount),
        albumCount: finite(artist.albumCount),
        playCount: null,
        membership: null,
        cover: coverUrl(artist.avatar),
        provider,
      }
    }
    case 'album':
    case 'mv':
      return null
    case 'playlist': {
      const playlist = item.playlist
      if (!playlist.name)
        return null
      return {
        id: playlist.id,
        kind: 'playlist',
        title: playlist.name,
        subtitle: playlist.owner?.trim() || null,
        duration: null,
        songCount: finite(playlist.songCount),
        albumCount: null,
        playCount: finite(playlist.playCount),
        membership: null,
        cover: coverUrl(playlist.cover),
        provider,
      }
    }
  }
}

export function registerSearchIpc(): void {
  if (installed)
    return
  installed = true
  const catalog = createMusicApi({ qqmusic: new QQMusicClient(), netease: neteaseSource })

  handleDesktopRequest(SEARCH_CATALOG, async (event, rawProvider: unknown, raw: unknown) => {
    const fromLibrary = heldWindow('library')?.webContents === event.sender
    if (!fromLibrary && !isSearchContents(event.sender))
      throw new Error('Catalog lookup is unavailable')
    const provider = providerIds.find(id => id === rawProvider)
    const request = parseCatalogRequest(raw)
    if (!provider || !request || (request.action === 'song' && !fromLibrary))
      throw new Error('Invalid catalog lookup')
    try {
      return await catalog.call(provider, request)
    }
    catch (error) {
      log.error('Music catalog request failed', { action: request.action, provider, error })
      throw new Error('Catalog lookup failed')
    }
  })

  handleDesktopRequest(SEARCH_QUERY, async (event, raw: unknown): Promise<SearchPage> => {
    if (!isSearchContents(event.sender))
      return blank()
    const request = parseRequest(raw)
    if (!request)
      return blank()
    if (isPluginId(request.provider)) {
      const active = pluginStore().activeMusic(request.provider)
      if (!active || request.kind !== 'song')
        return blank(request.kind)
      try {
        const result = await searchPlugin(active, request.keyword, request.page, PAGE_SIZE)
        active.signal.throwIfAborted()
        const { id, name } = active.manifest
        const items = result.songs.map((song): SearchHit => ({
          id: song.id,
          title: song.title,
          subtitle: join([song.artist, song.album], ' · '),
          kind: 'song',
          provider: id,
          providerName: name,
          songArtist: song.artist,
          songAlbum: song.album,
          duration: song.duration,
          songCount: null,
          albumCount: null,
          playCount: null,
          membership: null,
          cover: null,
        }))
        return { kind: 'song', page: request.page, total: result.total, hasMore: result.hasMore && request.page < MAX_PAGE, items }
      }
      catch {
        throw new Error('Plugin provider search failed')
      }
    }
    try {
      const provider = request.provider ?? 'qqmusic'
      const result = await catalog.call(provider, {
        action: 'search', keyword: request.keyword, type: request.kind, page: request.page, limit: PAGE_SIZE,
      })
      const items = result.items.flatMap((item) => {
        const hit = mapHit(item)
        return hit ? [hit] : []
      })
      const total = finite(result.total) ?? 0
      return {
        kind: request.kind,
        page: result.page,
        total,
        hasMore: morePages(result.page, total, items.length),
        items,
      }
    }
    catch (error) {
      log.error('Search request failed', { error })
      throw new Error(`search failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  })

  onDesktopMessage(SEARCH_DISMISS, (event) => {
    if (!isSearchContents(event.sender))
      return
    concealSearchWindow()
  })

  onDesktopMessage(SEARCH_COMPOSING, (event, raw: unknown) => {
    if (!isSearchContents(event.sender) || typeof raw !== 'boolean')
      return
    setSearchImeComposing(raw)
  })

  onDesktopMessage(SEARCH_RESIZE, (event, raw: unknown) => {
    if (!isSearchContents(event.sender) || typeof raw !== 'number')
      return
    resizeSearchWindow(raw)
  })
}
