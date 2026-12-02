// Shared by the library panel, the settings page, and the Electron main
// process. No DOM, Node, or Electron imports: both typechecks have to accept it.

import { DEFAULT_MEMBERSHIP, isMembership, type Membership } from './membership'

/**
 * The three shelves the panel shows.
 *
 * Duplicated from `packages/providers/src/music/model.ts` rather than imported,
 * for the same reason as the membership ladder: this file is bundled into the
 * sandboxed preload, which cannot resolve workspace packages at runtime. Keep
 * the two lists identical.
 */
export const librarySections = ['recent', 'liked', 'playlists'] as const

export type LibrarySection = (typeof librarySections)[number]

export function isLibrarySection(value: unknown): value is LibrarySection {
  return typeof value === 'string' && (librarySections as readonly string[]).includes(value)
}

/** Which screen edge the panel is parked on. */
export const librarySides = ['left', 'right'] as const

export type LibrarySide = (typeof librarySides)[number]

export function isLibrarySide(value: unknown): value is LibrarySide {
  return value === 'left' || value === 'right'
}

/**
 * Platforms the sheet can read a library from, in the order the switch lists
 * them.
 *
 * Mirrors `providerIds` in `@quickplay/providers` and the host resolver's own
 * list. It is repeated here because this file is bundled into the sandboxed
 * preload, which cannot resolve workspace packages at runtime — the settings
 * store and the IPC validators both read this copy.
 */
export const libraryProviderIds = ['qqmusic'] as const

export type LibraryProviderId = (typeof libraryProviderIds)[number]

export function isLibraryProviderId(value: unknown): value is LibraryProviderId {
  return typeof value === 'string' && (libraryProviderIds as readonly string[]).includes(value)
}

/**
 * One song row.
 *
 * Flat on purpose: this is what crosses IPC, and the panel paints it and hands
 * it to the capsule — both of which want the copy, not the catalog graph. The
 * fields match `PlayPayload` plus the plan gate, so a pick needs no reshaping.
 */
export interface LibrarySong {
  /** Provider id the song belongs to, e.g. `qqmusic`. */
  provider: string
  /** Provider song id — the mid for QQ Music. */
  id: string
  name: string
  /** Joined artist names, empty when unknown. */
  artist: string
  /** Album name, empty when unknown. */
  album: string
  /** Seconds, null when the provider did not report one. */
  duration: number | null
  /** Absolute cover url, null when the provider has none. */
  artwork: string | null
  /** Plan required to play at all. */
  membership: Membership
}

/**
 * One playlist row.
 *
 * `system` marks the platform's own auto-maintained shelves so a view can give
 * them their own glyph: "我喜欢" is not a playlist the listener built.
 */
export interface LibraryPlaylistRow {
  provider: string
  id: string
  name: string
  cover: string | null
  owner: string | null
  songCount: number | null
  system: 'liked' | 'recent' | null
}

/** One shelf request. `page` is 1-based. */
export interface LibraryPageRequest {
  provider: string
  section: LibrarySection
  page: number
  limit: number
}

/**
 * One answered shelf.
 *
 * Only the list the request named is populated: `songs` for recent/liked,
 * `playlists` for the playlist shelf. `source` says where it came from, because
 * a host-side play journal and a platform shelf answer the same question
 * differently and the view must be able to say which one it is showing.
 */
export interface LibraryPage {
  provider: string
  section: LibrarySection
  page: number
  songs: LibrarySong[]
  playlists: LibraryPlaylistRow[]
  total: number
  hasMore: boolean
  /** False when the platform needs a session and none is saved. */
  signedIn: boolean
  source: 'platform' | 'journal'
}

/** One opened playlist, with its first page of songs. */
export interface LibraryPlaylistDetail {
  provider: string
  id: string
  name: string
  cover: string | null
  owner: string | null
  songCount: number | null
  songs: LibrarySong[]
  page: number
  total: number
  hasMore: boolean
}

/**
 * What the settings page reads and writes.
 *
 * The edge is a window property; the provider is a content property: it says
 * which platform the shelves are read from, and it is saved for the same reason
 * — a listener who only ever uses one platform should not have to re-pick it on
 * every open.
 */
export interface LibrarySettings {
  side: LibrarySide
  provider: LibraryProviderId
}

/**
 * The defaults a fresh install starts from.
 *
 * The right edge, because the capsule already lives at the bottom centre and a
 * listener reading a list usually has their app content on the left. The first
 * platform, because it is the only one the catalog ships.
 */
export const DEFAULT_LIBRARY_SETTINGS: LibrarySettings = { side: 'right', provider: 'qqmusic' }

/**
 * The settings an unreadable or partial stored file still describes.
 *
 * The two fields are settled independently: a file written before the platform
 * field existed still names a valid edge, and losing the saved edge because one
 * field is stale would move the window for no reason. Anything unrecognised
 * falls back to its own default rather than discarding the whole record.
 */
export function librarySettings(value: unknown): LibrarySettings {
  const body = value && typeof value === 'object' ? value as Record<string, unknown> : null
  return {
    side: isLibrarySide(body?.side) ? body.side : DEFAULT_LIBRARY_SETTINGS.side,
    provider: isLibraryProviderId(body?.provider) ? body.provider : DEFAULT_LIBRARY_SETTINGS.provider,
  }
}

/** The shelves a fresh panel asks for, in the order the rail paints them. */
export const libraryShelfOrder: readonly LibrarySection[] = librarySections

/** Rows per shelf page. */
export const LIBRARY_PAGE_SIZE = 50

/** Longest provider id the host accepts from a renderer. */
export const LIBRARY_PROVIDER_LIMIT = 32

/** Provider ids are lowercase slugs, like the lyric bridge. */
export const LIBRARY_PROVIDER_PATTERN = /^[a-z]{1,32}$/

/** Provider entity ids are alphanumeric (mid-shaped). */
export const LIBRARY_ID_PATTERN = /^[0-9A-Za-z]{1,128}$/

/** Longest page number a renderer may ask for. */
export const LIBRARY_MAX_PAGE = 200

/** Structural check for a shelf request arriving over IPC. */
export function isLibraryPageRequest(value: unknown): value is LibraryPageRequest {
  if (!value || typeof value !== 'object')
    return false
  const body = value as Record<string, unknown>
  if (typeof body.provider !== 'string' || !LIBRARY_PROVIDER_PATTERN.test(body.provider))
    return false
  if (!isLibrarySection(body.section))
    return false
  if (typeof body.page !== 'number' || !Number.isInteger(body.page) || body.page < 1 || body.page > LIBRARY_MAX_PAGE)
    return false
  if (typeof body.limit !== 'number' || !Number.isInteger(body.limit) || body.limit < 1)
    return false
  return true
}

/** Structural check for the membership field on an incoming row. */
export function librarySong(value: unknown): LibrarySong | null {  if (!value || typeof value !== 'object')
    return null
  const body = value as Record<string, unknown>
  if (typeof body.provider !== 'string' || !LIBRARY_PROVIDER_PATTERN.test(body.provider))
    return null
  if (typeof body.id !== 'string' || !LIBRARY_ID_PATTERN.test(body.id))
    return null
  if (typeof body.name !== 'string' || body.name.trim().length === 0)
    return null
  return {
    provider: body.provider,
    id: body.id,
    name: body.name.slice(0, 256),
    artist: typeof body.artist === 'string' ? body.artist.slice(0, 256) : '',
    album: typeof body.album === 'string' ? body.album.slice(0, 256) : '',
    duration: typeof body.duration === 'number' && Number.isFinite(body.duration) && body.duration >= 0
      ? body.duration
      : null,
    artwork: absoluteCover(body.artwork),
    membership: isMembership(body.membership) ? body.membership : DEFAULT_MEMBERSHIP,
  }
}

/** Covers have to be absolute and secure, or the renderer cannot fetch them. */
function absoluteCover(value: unknown): string | null {
  if (typeof value !== 'string')
    return null
  const trimmed = value.trim()
  const absolute = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed
  if (!/^https?:\/\//i.test(absolute))
    return null
  return absolute.replace(/^http:\/\//i, 'https://')
}
