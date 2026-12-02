/**
 * The host's own play journal, bound to the app's data directory.
 *
 * QQ exposes no recent-play read to a web client — its own "最近播放" comes from
 * a private, session-bound module that answers "no such module" to every name
 * (verified with a live probe), so there is nothing upstream to ask. Rather than
 * guess a call that might one day return somebody else's history, QuickPlay
 * keeps its own: every track the capsule starts is appended here, and the
 * panel's "recent" shelf reads this file.
 *
 * The rules (newest first, one row per song, bounded) live in `./journal-store`
 * so they can be tested without a host process. This file only decides where the
 * file lives.
 */

import { join } from 'node:path'
import { app } from 'electron'
import type { LibrarySong } from '../../../shared/library.js'
import { createPlayJournal, type PlayJournal } from './journal-store.js'

const JOURNAL_FILE = 'play-journal.json'

let journal: PlayJournal | null = null

function store(): PlayJournal {
  journal ??= createPlayJournal(join(app.getPath('userData'), JOURNAL_FILE))
  return journal
}

/** Records that a song started. A replay moves it to the top rather than duplicating it. */
export function recordPlay(song: LibrarySong): void {
  store().record(song)
}

/** One page of the journal, newest first. `provider` narrows it to one platform. */
export function recentPlays(page: number, limit: number, provider?: string): {
  songs: LibrarySong[]
  total: number
  hasMore: boolean
} {
  return store().page(page, limit, provider ? { provider } : undefined)
}
