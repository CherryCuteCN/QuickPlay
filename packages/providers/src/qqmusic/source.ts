/**
 * QQ Music adapter for the shared catalog call surface.
 */

import type {
  Album,
  AlbumHit,
  AlbumPage,
  AlbumRef,
  Artist,
  ArtistHit,
  ArtistRef,
  ArtistSongsQuery,
  Highlight,
  LibraryPage,
  LibraryPlaylist,
  LibraryQuery,
  Lyric,
  MvHit,
  PageQuery,
  Playback,
  Playlist,
  PlaylistHit,
  PlayQuality,
  QualityOffers,
  SearchHit,
  SearchQuery,
  SearchResult,
  SearchType,
  Song,
  SongPage,
  Suggestions,
} from '../music/model'
import {
  DEFAULT_QUALITY_REQUEST,
  qualityShortfall,
  reachableOffers,
} from '../music/quality'
import { DEFAULT_MEMBERSHIP } from '../music/membership'
import { FREE_SUBSCRIPTION, type AccountStatus } from '../music/account'
import type { MusicSource } from '../music/source'
import { getAlbumDetail, getAlbumSongs, getSingerAlbums, type QQMusicCatalogAlbum } from './api/album'
import { chooseStream, mergeDeclaredSizes, qualityOffers } from './api/play'
import { getLibraryPlaylists, getLikedPage, type QQMusicLibraryPlaylist } from './api/library'
import type { QQMusicClient } from './client'
import type {
  QQMusicAlbumHit,
  QQMusicLyric,
  QQMusicMvHit,
  QQMusicPlaylistDetail,
  QQMusicPlaylistHit,
  QQMusicSearchResult,
  QQMusicSearchType,
  QQMusicSinger,
  QQMusicSingerDetail,
  QQMusicSingerHit,
  QQMusicSong,
} from './types'

const PROVIDER = 'qqmusic' as const

export function createQQMusicSource(client: QQMusicClient): MusicSource {
  return {
    provider: PROVIDER,
    search: query => search(client, query),
    suggest: keyword => suggest(client, keyword),
    song: id => song(client, id),
    lyric: id => lyric(client, id),
    playlist: (id, page) => playlist(client, id, page),
    artist: id => artist(client, id),
    artistSongs: (id, query) => artistSongs(client, id, query),
    artistAlbums: (id, page) => artistAlbums(client, id, page),
    album: async id => mapCatalogAlbum(await getAlbumDetail(client.context(), id)),
    albumSongs: async (id, page) => mapSongPage(await getAlbumSongs(client.context(), id, page)),
    highlight: id => highlight(client, id),
    qualities: id => qualities(client, id),
    play: (id, quality) => play(client, id, quality),
    account: () => account(client),
    library: query => library(client, query),
  }
}

/**
 * The listener's own shelves.
 *
 * `recent` answers null on purpose: QQ exposes no recent-play read to a web
 * client (see `../api/library`), so the host keeps that shelf itself and this
 * adapter must not pretend an empty list is the answer.
 *
 * `liked` needs two calls, not one: the collection is a playlist whose id is a
 * per-account `tid` that only the playlist list reports. There is no stable id to
 * hard-code — asking for `201` is answered with `-100006`, which is exactly the
 * bug this shape avoids.
 */
async function library(client: QQMusicClient, query: LibraryQuery): Promise<LibraryPage | null> {
  if (!client.isLogin())
    return { provider: PROVIDER, section: query.section, songs: [], playlists: [], total: 0, hasMore: false, signedIn: false }
  if (query.section === 'recent')
    return null

  const uin = client.getCredential()?.uin ?? ''
  const page = { page: query.page, limit: query.limit }

  if (query.section === 'liked') {
    // The liked slot is a fixed part of the playlist list, so this is one extra
    // request with a small limit — not the whole library.
    const owned = await getLibraryPlaylists(client.context(), uin, { page: 1, limit: 100 })
    if (!owned)
      return { provider: PROVIDER, section: 'liked', songs: [], playlists: [], total: 0, hasMore: false, signedIn: false }
    const liked = owned.playlists.find(playlist => playlist.system === 'liked')
    // A signed-in account with no liked slot has an empty collection, not a
    // broken call: the platform simply has not created the slot yet.
    if (!liked)
      return { provider: PROVIDER, section: 'liked', songs: [], playlists: [], total: 0, hasMore: false, signedIn: true }
    const songs = await getLikedPage(client.context(), liked.id, page)
    return {
      provider: PROVIDER,
      section: 'liked',
      songs: songs.songs.map(mapSong),
      playlists: [],
      total: songs.total,
      hasMore: songs.hasMore,
      signedIn: true,
    }
  }

  const listed = await getLibraryPlaylists(client.context(), uin, page)
  if (!listed)
    return { provider: PROVIDER, section: 'playlists', songs: [], playlists: [], total: 0, hasMore: false, signedIn: false }
  return {
    provider: PROVIDER,
    section: 'playlists',
    songs: [],
    // The liked slot has its own shelf, so listing it here too would show the
    // same collection twice under two different names.
    playlists: listed.playlists.filter(playlist => playlist.system === null).map(toLibraryPlaylist),
    total: listed.total,
    hasMore: listed.hasMore,
    signedIn: true,
  }
}

/** The provider's playlist row in the neutral shape. */
function toLibraryPlaylist(row: QQMusicLibraryPlaylist): LibraryPlaylist {
  return {
    provider: PROVIDER,
    id: row.id,
    name: row.name,
    cover: row.cover,
    owner: row.owner,
    songCount: row.songCount,
    system: row.system,
  }
}

/**
 * The account row a settings screen renders: plan, end date, renewal state.
 *
 * A lookup that fails degrades to the guest answer instead of throwing — the
 * same rule the quality menu follows, so a network blip never blanks out the
 * account section.
 */
async function account(client: QQMusicClient): Promise<AccountStatus> {
  const subscription = await client.getAccount().catch(() => FREE_SUBSCRIPTION)
  return { provider: PROVIDER, ...subscription }
}

async function search(client: QQMusicClient, query: SearchQuery): Promise<SearchResult> {
  const type = query.type ?? 'song'
  const result = await client.search(query.keyword, toQQSearchType(type), pageOf(query))
  return {
    provider: PROVIDER,
    type,
    keyword: result.keyword,
    page: result.page,
    limit: result.limit,
    total: result.total,
    items: result.items.flatMap((item) => {
      const hit = mapSearchHit(item)
      return hit ? [hit] : []
    }),
  }
}

async function suggest(client: QQMusicClient, keyword: string): Promise<Suggestions> {
  const result = await client.suggest(keyword)
  return {
    provider: PROVIDER,
    keyword,
    songs: result.songs,
    artists: result.singers,
  }
}

async function song(client: QQMusicClient, id: string): Promise<Song | null> {
  const found = await client.getSongInfo(id)
  return found ? mapSong(found) : null
}

async function lyric(client: QQMusicClient, id: string): Promise<Lyric> {
  return mapLyric(await client.getLyric(id))
}

/**
 * The chorus start for one track.
 *
 * Delegates to the client so this adapter and the desktop bridge share one
 * priority order (platform position, then lyric fallback) instead of drifting.
 */
async function highlight(client: QQMusicClient, id: string): Promise<Highlight> {
  return client.getHighlight(id)
}

async function playlist(client: QQMusicClient, id: string, page?: PageQuery): Promise<Playlist> {
  return mapPlaylist(await client.getPlaylistDetail(id, pageOf(page)))
}

async function artist(client: QQMusicClient, id: string): Promise<Artist> {
  return mapArtist(await client.getSingerInfo(id))
}

async function artistSongs(client: QQMusicClient, id: string, query?: ArtistSongsQuery): Promise<SongPage> {
  const result = await client.getSingerSongs(id, { ...pageOf(query), order: query?.order })
  return mapSongPage(result)
}

function mapSongPage(result: { total: number, songs: QQMusicSong[], hasMore: boolean }): SongPage {
  return {
    provider: PROVIDER,
    total: result.total,
    songs: result.songs.map(mapSong),
    hasMore: result.hasMore,
  }
}

async function artistAlbums(client: QQMusicClient, id: string, page?: PageQuery): Promise<AlbumPage> {
  const result = await getSingerAlbums(client.context(), id, page)
  return { ...result, provider: PROVIDER, albums: result.albums.map(mapCatalogAlbum) }
}

function mapCatalogAlbum(album: QQMusicCatalogAlbum): Album {
  const picture = album.pictureMid || album.mid
  return {
    provider: PROVIDER,
    id: album.mid,
    name: album.name,
    cover: /^[A-Za-z0-9_]+$/.test(picture)
      ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${picture}.jpg`
      : null,
    artists: album.singers.map(mapArtistRef),
    songCount: album.songCount,
    description: album.description?.trim() || null,
    releaseDate: album.releaseDate || null,
  }
}

/**
 * Probes the platform for one song and reports its full quality menu.
 *
 * The vkey probe is the only authority: it signs a url for exactly the tiers the
 * account is entitled to, so nothing here needs to guess from a plan flag. The
 * account's plan is still reported, because a refused tier's badge names it.
 */
async function qualities(client: QQMusicClient, id: string): Promise<QualityOffers> {
  const [detail, file] = await Promise.all([
    client.getSongInfo(id).catch(() => null),
    client.getTrackFile(id).catch(() => null),
  ])
  const options = await client.getPlayOptions(id, detail?.mediaMid ?? file?.mediaMid ?? undefined).catch(() => [])
  // Song detail omits the modern-quality slots; the file table is the source
  // that reports them, so its sizes win where both speak.
  const offers = qualityOffers(options, mergeDeclaredSizes(sizesOf(detail), file?.sizes))
  return {
    provider: PROVIDER,
    songId: id,
    offers,
    membership: detail?.membership ?? DEFAULT_MEMBERSHIP,
    best: reachableOffers(offers)[0]?.quality ?? null,
    accountMembership: await client.getMembership().catch(() => DEFAULT_MEMBERSHIP),
  }
}

async function play(client: QQMusicClient, id: string, quality: PlayQuality = DEFAULT_QUALITY_REQUEST): Promise<Playback | null> {
  const [detail, file] = await Promise.all([
    client.getSongInfo(id).catch(() => null),
    client.getTrackFile(id).catch(() => null),
  ])
  const options = await client.getPlayOptions(id, detail?.mediaMid ?? file?.mediaMid ?? undefined)
  const offers = qualityOffers(options, mergeDeclaredSizes(sizesOf(detail), file?.sizes))
  // One decision, made before anything is attached: the best file this song has
  // that this account can stream. Walking the ladder here instead started
  // playback on a signed-but-absent tier and cost the opening of the track.
  const chosen = chooseStream(offers, options, quality)
  if (!chosen)
    return null
  return {
    provider: PROVIDER,
    songId: id,
    url: chosen.url,
    // `quality` echoes the request as asked (`auto` included); `target` is the
    // rung it resolved to, which is what a shortfall message must name.
    quality,
    target: chosen.target,
    delivered: chosen.offer.quality,
    shortfall: qualityShortfall(quality, chosen.offer.quality, offers),
    deliveredTierId: chosen.offer.id,
    bitrateKbps: chosen.offer.bitrateKbps,
    format: chosen.offer.format,
    // Best first, which is the order the probe returned.
    available: reachableOffers(offers).map(offer => offer.quality),
    tiers: offers,
  }
}

function sizesOf(detail: QQMusicSong | null): Record<string, number | null> | undefined {
  if (!detail) return undefined
  return detail.sizes as Record<string, number | null>
}

function pageOf(query: PageQuery | undefined): { page?: number, limit?: number } {
  return { page: query?.page, limit: query?.limit }
}

function toQQSearchType(type: SearchType): QQMusicSearchType {
  return type === 'artist' ? 'singer' : type
}

function mapSong(song: QQMusicSong): Song {
  return {
    provider: PROVIDER,
    id: song.mid,
    name: song.name,
    artists: song.singers.map(mapArtistRef),
    album: song.album ? mapAlbumRef(song.album.mid, song.album.name) : null,
    duration: song.interval,
    membership: song.membership,
    // The inline position is free to read (it arrives with the song payload), so
    // a list can mark the hook without a request per row.
    highlight: song.hookAt === null ? null : { at: song.hookAt, source: 'platform' },
  }
}

function mapArtistRef(singer: QQMusicSinger): ArtistRef {
  return { provider: PROVIDER, id: singer.mid, name: singer.name }
}

function mapAlbumRef(id: string, name: string): AlbumRef {
  return { provider: PROVIDER, id, name }
}

/**
 * The provider's sheet in the catalogue's own shape.
 *
 * Both are the neutral lyric line now — the reader already answers in the shape
 * the view draws — but `Lyric` carries the catalog identity a caller may not
 * have kept, so the fields are copied across explicitly rather than spread.
 */
function mapLyric(lyric: QQMusicLyric): Lyric {
  return {
    provider: PROVIDER,
    songId: lyric.songId,
    lines: lyric.lines.map(line => ({
      time: line.time,
      text: line.text,
      translation: line.translation,
      end: line.end,
      words: line.words,
    })),
  }
}

function mapPlaylist(detail: QQMusicPlaylistDetail): Playlist {
  return {
    provider: PROVIDER,
    id: String(detail.info.disstid),
    name: detail.info.name,
    cover: detail.info.picUrl,
    owner: detail.info.creatorName,
    songCount: detail.info.songCount,
    songs: detail.songs.map(mapSong),
    total: detail.total,
    hasMore: detail.hasMore,
  }
}

function mapArtist(detail: QQMusicSingerDetail): Artist {
  return {
    provider: PROVIDER,
    id: detail.mid,
    name: detail.name,
    avatar: detail.avatar?.replace(/^http:\/\//i, 'https://').replace(/^\/\//, 'https://') || null,
    introduction: detail.introduction,
  }
}

function mapSearchHit(item: QQMusicSearchResult['items'][number]): SearchHit | null {
  switch (item.type) {
    case 'song':
      return item.song ? { provider: PROVIDER, type: 'song', song: mapSong(item.song) } : null
    case 'singer':
      return item.singer ? { provider: PROVIDER, type: 'artist', artist: mapArtistHit(item.singer) } : null
    case 'album':
      return item.album ? { provider: PROVIDER, type: 'album', album: mapAlbumHit(item.album) } : null
    case 'playlist':
      return item.playlist ? { provider: PROVIDER, type: 'playlist', playlist: mapPlaylistHit(item.playlist) } : null
    case 'mv':
      return item.mv ? { provider: PROVIDER, type: 'mv', mv: mapMvHit(item.mv) } : null
    default: {
      const unreachable: never = item.type
      return unreachable
    }
  }
}

function mapArtistHit(singer: QQMusicSingerHit): ArtistHit {
  return {
    provider: PROVIDER,
    id: singer.mid,
    name: singer.name,
    avatar: singer.avatar,
    songCount: singer.songCount,
    albumCount: singer.albumCount,
  }
}

function mapAlbumHit(album: QQMusicAlbumHit): AlbumHit {
  return {
    provider: PROVIDER,
    id: album.mid,
    name: album.name,
    cover: album.cover,
    artists: album.singers.map(mapArtistRef),
    songCount: album.songCount,
  }
}

function mapPlaylistHit(playlist: QQMusicPlaylistHit): PlaylistHit {
  return {
    provider: PROVIDER,
    id: String(playlist.disstid),
    name: playlist.name,
    cover: playlist.picUrl,
    owner: playlist.creatorName,
    songCount: playlist.songCount,
    playCount: playlist.listenCount,
  }
}

function mapMvHit(mv: QQMusicMvHit): MvHit {
  return {
    provider: PROVIDER,
    id: mv.id === null ? null : String(mv.id),
    name: mv.name,
    cover: mv.cover,
    duration: mv.duration,
    artists: mv.singers.map(mapArtistRef),
  }
}
