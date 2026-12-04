import type {QQMusicPlaylistDetail} from '../types'

export interface PageOptions {
  page?: number
  limit?: number
}

export interface PlaylistWatchOptions {
  /** Refresh interval in ms (default 60000). */
  intervalMs?: number
  /** Fetch once immediately before the first interval elapses (default true). */
  immediate?: boolean
  /** Number of songs fetched per refresh (default 100). */
  limit?: number
  /** Called with the fresh detail; only on actual changes by default. */
  onChange?: (detail: QQMusicPlaylistDetail) => void
  /** Called with every error; the watcher keeps running afterwards. */
  onError?: (error: unknown) => void
  /** Emit onChange even when nothing changed (default false). */
  alwaysNotify?: boolean
}

export interface PlaylistWatcherHandle {
  /** Cancel the interval. */
  stop(): void
  /** Run a refresh right now, outside the interval. */
  refresh(): Promise<QQMusicPlaylistDetail | null>
}

/** Clamp page/limit the way the list endpoints expect. */
export function resolvePage(options: PageOptions, defaultLimit: number): {page: number; limit: number} {
  return {
    page: Math.max(1, options.page ?? 1),
    limit: Math.min(100, Math.max(1, options.limit ?? defaultLimit)),
  }
}

export function hasCatalogPageAfter(begin: number, limit: number, count: number, total: number | null): boolean {
  return count > 0 && (total === null ? count >= limit : begin + limit < total)
}
