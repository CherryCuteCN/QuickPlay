// Shared by the search palette and the Electron main process.
// No DOM, Node, or Electron imports: both typechecks have to accept this file.

import type { PluginId } from '@quickplay/plugins'
import type { Membership } from './membership'
import type { MusicRequest, MusicResult, ProviderId } from '@quickplay/providers'

export const searchKinds = ['song', 'artist', 'playlist'] as const

export type SearchKind = (typeof searchKinds)[number]

export type SearchProvider = ProviderId | PluginId

export interface CatalogTarget {
  kind: 'artist' | 'album' | 'playlist'
  provider: ProviderId
  id: string
  name: string
  cover: string | null
}

export type CatalogRequest = Extract<MusicRequest, {
  action: 'artist' | 'artistSongs' | 'artistAlbums' | 'album' | 'albumSongs' | 'song' | 'playlist'
}>

export type CatalogLookup = <R extends CatalogRequest>(provider: ProviderId, request: R) => Promise<MusicResult<R>>

export interface SearchRequest {
  keyword: string
  provider?: SearchProvider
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
   * Which plan this song needs before it plays, null for artists and playlists,
   * which are not membership gates. The level matters because it is what a row
   * badge says: a track a VIP can play is not the same as one only a super
   * member can.
   */
  membership: Membership | null
  cover: string | null
  provider: SearchProvider
  providerName?: string
  songArtist?: string
  songAlbum?: string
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
