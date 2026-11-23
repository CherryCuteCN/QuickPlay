// Shared by the search palette and the Electron main process.
// No DOM, Node, or Electron imports: both typechecks have to accept this file.

export const searchKinds = ['song', 'artist', 'playlist'] as const

export type SearchKind = (typeof searchKinds)[number]

export type SearchProvider = 'qqmusic'

export interface SearchRequest {
  keyword: string
  kind: SearchKind
  /** 1-based page. Each page is one batch. */
  page: number
}

export interface SearchHit {
  id: string
  kind: SearchKind
  title: string
  subtitle: string | null
  /** Duration in seconds for songs and videos. */
  duration: number | null
  songCount: number | null
  albumCount: number | null
  /** Playlist play count, when the provider reports one. */
  playCount: number | null
  /**
   * True when this song needs a paid membership to play.
   * Null for artists and playlists, which are not membership gates.
   */
  membership: boolean | null
  cover: string | null
  provider: SearchProvider
}

export interface SearchPage {
  kind: SearchKind
  page: number
  total: number
  hasMore: boolean
  items: SearchHit[]
}

export function isSearchKind(value: unknown): value is SearchKind {
  return typeof value === 'string' && (searchKinds as readonly string[]).includes(value)
}
