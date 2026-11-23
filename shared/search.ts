// Shared by the search palette and the Electron main process.
// No DOM, Node, or Electron imports: both typechecks have to accept this file.

export type SearchProvider = 'qqmusic'

export interface SearchHit {
  id: string
  title: string
  artists: string
  album: string | null
  /** Duration in seconds, when the provider reports one. */
  duration: number | null
  /** Album art URL. Null when the provider has no artwork for this song. */
  cover: string | null
  provider: SearchProvider
}
