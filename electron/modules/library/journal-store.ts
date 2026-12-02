/**
 * The play journal's storage and rules, with no Electron dependency.
 *
 * Split from `./journal` so the ordering rules can be tested — and, more
 * importantly, so they can be reasoned about — without a host process. The
 * Electron module is a thin binding of this store to the user-data path.
 *
 * Two properties matter and are easy to break:
 *
 * - **Newest first, one entry per song.** Replaying a track does not grow the
 *   list; it moves that song to the top. That is what a platform's own shelf
 *   does, and it is what makes the shelf useful.
 * - **Bounded.** A journal that grows forever becomes a slow file to read on
 *   every panel open, so it is trimmed to `limit` entries.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { LibrarySong } from '../../../shared/library.js'

/** How many songs the shelf remembers. Well past what anyone scrolls. */
export const JOURNAL_LIMIT = 500
/** Longest file the reader will parse, so a corrupt file cannot stall startup. */
const MAX_FILE_BYTES = 4 * 1024 * 1024

export interface JournalPage {
  songs: LibrarySong[]
  total: number
  hasMore: boolean
}

/** Narrows a page request to one platform's plays, when the shelf asks for one. */
export interface JournalFilter {
  /**
   * Provider id to keep, or undefined for every platform.
   *
   * A shelf is one platform's library, so its "recent" rows must be that
   * platform's plays; without this, switching platforms would leave yesterday's
   * other-platform history in a list that now claims to be somewhere else.
   */
  provider?: string
}

export interface PlayJournal {
  /** Records that a song started; a replay moves it to the top. */
  record: (song: LibrarySong) => void
  /** One page, newest first. */
  page: (page: number, limit: number, filter?: JournalFilter) => JournalPage
  /** How many songs are remembered. */
  count: () => number
}

/**
 * A journal backed by one JSON file.
 *
 * Reads are lazy and cached: the file is parsed once, then the in-memory copy
 * answers. Writes go through a temp file and a rename, so a process killed
 * mid-write leaves the previous journal intact rather than a truncated one.
 */
export function createPlayJournal(filePath: string, options: { limit?: number } = {}): PlayJournal {
  const limit = Math.max(1, options.limit ?? JOURNAL_LIMIT)
  let loaded = false
  let songs: LibrarySong[] = []

  const read = (): LibrarySong[] => {
    if (loaded)
      return songs
    loaded = true
    let raw: string
    try {
      const bytes = readFileSync(filePath)
      if (bytes.byteLength > MAX_FILE_BYTES)
        return songs
      raw = bytes.toString('utf8')
    }
    catch {
      // No journal yet: the first play creates one.
      return songs
    }
    try {
      const parsed: unknown = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object')
        return songs
      const stored = (parsed as { songs?: unknown }).songs
      if (!Array.isArray(stored))
        return songs
      songs = stored.flatMap(entry => sanitize(entry))
    }
    catch {
      // A malformed journal is an empty journal, never a failure.
    }
    return songs
  }

  const write = (next: LibrarySong[]): void => {
    songs = next
    loaded = true
    const tmp = `${filePath}.${process.pid}.tmp`
    try {
      mkdirSync(dirname(filePath), { recursive: true })
      writeFileSync(tmp, JSON.stringify({ songs: next }), { mode: 0o600 })
      renameSync(tmp, filePath)
    }
    catch {
      // The in-memory journal still answers this session.
    }
  }

  return {
    record(song) {
      if (!song.id || !song.name)
        return
      const current = read()
      const identity = key(song)
      // The same play reported twice in a row is one play: the capsule's `play`
      // is the single entry point every surface goes through, and anything else
      // that also observed the pick must not add a second row.
      const head = current[0]
      if (head && key(head) === identity)
        return
      const rest = current.filter(entry => key(entry) !== identity)
      write([song, ...rest].slice(0, limit))
    },
    page(page, pageSize, filter) {
      const all = filter?.provider ? read().filter(entry => entry.provider === filter.provider) : read()
      const size = Math.max(1, pageSize)
      const start = Math.max(0, (Math.max(1, page) - 1) * size)
      return {
        songs: all.slice(start, start + size),
        total: all.length,
        hasMore: start + size < all.length,
      }
    },
    count() {
      return read().length
    },
  }
}

/** The same song, whichever provider issued it — a mid is unique only per platform. */
function key(song: Pick<LibrarySong, 'provider' | 'id'>): string {
  return `${song.provider}:${song.id}`
}

/** One stored row, narrowed back to the shared shape. */
function sanitize(value: unknown): LibrarySong[] {
  if (!value || typeof value !== 'object')
    return []
  const body = value as Record<string, unknown>
  if (typeof body.provider !== 'string' || typeof body.id !== 'string' || typeof body.name !== 'string')
    return []
  return [{
    provider: body.provider,
    id: body.id,
    name: body.name,
    artist: typeof body.artist === 'string' ? body.artist : '',
    album: typeof body.album === 'string' ? body.album : '',
    duration: typeof body.duration === 'number' && Number.isFinite(body.duration) ? body.duration : null,
    artwork: typeof body.artwork === 'string' ? body.artwork : null,
    membership: body.membership === 'vip' || body.membership === 'svip' ? body.membership : 'free',
  }]
}
