/**
 * The library surfaces, provider-neutral.
 *
 * The panel asks for a shelf by name — `recent`, `liked`, `playlists` — and this
 * module answers, whichever platform is signed in. Two sources are involved and
 * the distinction is the point:
 *
 * - `recent` is answered by the host's own play journal. No platform in this app
 *   exposes a recent-play read (see `../library/journal`), so the shelf is what
 *   QuickPlay itself remembers.
 * - `liked` and `playlists` are answered by the provider, through one neutral
 *   call. A platform that cannot answer (or a caller with no session) yields an
 *   empty shelf with `signedIn` telling the view why it is empty.
 */

import {
  createMusicApi,
  type LibraryPage as CatalogLibraryPage,
  type LibraryPlaylist,
  type ProviderId,
  type Song,
} from '@quickplay/providers'
import { QQMusicClient } from '@quickplay/providers'
import {
  libraryProviderIds,
  type LibraryPage,
  type LibraryPageRequest,
  type LibraryPlaylistDetail,
  type LibraryPlaylistRow,
  type LibrarySong,
} from '../../../shared/library.js'
import { LIBRARY_PAGE_SIZE } from '../../../shared/library.js'
import { logger } from '../log/index.js'
import { neteaseSource } from '../providers/netease/session.js'
import { savedCredential } from '../providers/qqmusic/store.js'
import { recentPlays } from './journal.js'
import { secureUrl, songArtwork } from './cover.js'

const log = logger('library')

/**
 * One music API instance, reused across calls.
 *
 * The QQ client caches the account lookup, so constructing a new client per
 * request would throw away exactly the thing that keeps the shelf from paying
 * for a plan lookup on every scroll.
 */
let music: ReturnType<typeof createMusicApi> | null = null
let client: QQMusicClient | null = null

function api(): ReturnType<typeof createMusicApi> {
  // Sign-in state lives on disk and can change while the app runs, so the
  // credential is re-read before every call rather than captured once.
  const credential = savedCredential()
  if (!client)
    client = new QQMusicClient({ credential })
  else
    client.setCredential(credential)
  music ??= createMusicApi({ qqmusic: client, netease: neteaseSource })
  return music
}

/**
 * Providers the shelf may ask.
 *
 * Read off the shared list the panel's switch paints, so a platform can never be
 * offered in the chip and then rejected here — the two would drift otherwise.
 */
const PROVIDERS: readonly ProviderId[] = libraryProviderIds

function isProvider(value: string): value is ProviderId {
  return (PROVIDERS as readonly string[]).includes(value)
}

/**
 * One page of a shelf.
 *
 * Never throws for the ordinary cases: an unsupported provider, an unsupported
 * shelf, or a signed-out session all come back as an honest empty page, because
 * the panel has nothing useful to do with an exception here and would otherwise
 * paint an error where "sign in to see your songs" is the right answer.
 */
export async function readPage(request: LibraryPageRequest): Promise<LibraryPage> {
  const empty = blankPage(request)
  if (!isProvider(request.provider))
    return empty

  if (request.section === 'recent')
    return recentPage(request)

  const result = await api()
    .call(request.provider, {
      action: 'library',
      section: request.section,
      page: request.page,
      limit: request.limit,
    })
    .catch((error: unknown) => {
      // A network failure is reported, not flattened into "empty": an empty
      // shelf must mean the listener has nothing, never that we could not ask.
      log.error('Could not load the music library', { error, provider: request.provider, section: request.section })
      throw error
    })

  return fromCatalog(request, result)
}

/** The journal shelf. Always "signed in": it is this device's own history. */
function recentPage(request: LibraryPageRequest): LibraryPage {
  // Filtered to the requested platform: the shelf is that platform's library,
  // so its history must be that platform's plays — otherwise switching
  // platforms leaves another platform's rows under the new label.
  const page = recentPlays(request.page, request.limit, request.provider)
  return {
    provider: request.provider,
    section: 'recent',
    page: request.page,
    songs: page.songs,
    playlists: [],
    total: page.total,
    hasMore: page.hasMore,
    signedIn: true,
    source: 'journal',
  }
}

/** The provider's answer in the panel's shape. */
function fromCatalog(request: LibraryPageRequest, page: CatalogLibraryPage | null): LibraryPage {
  if (!page)
    return blankPage(request)
  return {
    provider: request.provider,
    section: request.section,
    page: request.page,
    songs: page.songs.map(toLibrarySong),
    playlists: page.playlists.map(toLibraryPlaylist),
    total: page.total,
    hasMore: page.hasMore,
    signedIn: page.signedIn,
    source: 'platform',
  }
}

function blankPage(request: LibraryPageRequest): LibraryPage {
  return {
    provider: request.provider,
    section: request.section,
    page: request.page,
    songs: [],
    playlists: [],
    total: 0,
    hasMore: false,
    signedIn: true,
    source: request.section === 'recent' ? 'journal' : 'platform',
  }
}

/**
 * A catalog song flattened to the IPC shape.
 *
 * The catalog model deliberately carries no artwork (a `Song` is identity plus
 * display copy), but a list row needs a cover, so the provider's own album-cover
 * pattern is applied here — the same one the search palette uses.
 */
export function toLibrarySong(song: Song): LibrarySong {
  return {
    provider: song.provider,
    id: song.id,
    name: song.name,
    artist: song.artists.map(artist => artist.name).join(' / '),
    album: song.album?.name ?? '',
    artists: song.artists,
    albumRef: song.album,
    duration: song.duration,
    artwork: songArtwork(song),
    membership: song.membership,
  }
}

function toLibraryPlaylist(row: LibraryPlaylist): LibraryPlaylistRow {
  return {
    provider: row.provider,
    id: row.id,
    name: row.name,
    // The platform hands these back over plain `http:`, and the renderer's CSP
    // only allows `https:` for artwork — an un-upgraded url renders as a blank
    // tile with no error, which is exactly how "playlists have no covers" looked.
    cover: secureUrl(row.cover),
    owner: row.owner,
    songCount: row.songCount,
    system: row.system,
  }
}

/**
 * One opened playlist, with its first page of songs.
 *
 * Read through the ordinary catalog playlist call, so the same normalization
 * every other playlist view uses applies here too.
 */
export async function readPlaylist(
  provider: string,
  playlistId: string,
  page = 1,
): Promise<LibraryPlaylistDetail | null> {
  if (!isProvider(provider))
    return null
  const result = await api()
    .call(provider, { action: 'playlist', id: playlistId, page, limit: LIBRARY_PAGE_SIZE })
    .catch((error: unknown) => {
      log.error('Could not load the playlist', { error, provider, playlistId })
      throw error
    })
  return {
    provider,
    id: result.id,
    name: result.name,
    // Same upgrade as the shelf row: the detail payload reports `http:` covers
    // and the page may only fetch `https:`.
    cover: secureUrl(result.cover),
    owner: result.owner,
    songCount: result.songCount,
    songs: result.songs.map(toLibrarySong),
    page,
    total: result.total,
    hasMore: result.hasMore,
  }
}
