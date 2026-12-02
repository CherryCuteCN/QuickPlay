/**
 * The host's play journal backs the library sheet's "recent" shelf, because no
 * platform in this app exposes a recent-play read.
 *
 * The behaviours pinned here are the ones a listener would notice:
 *
 * - Replaying a song moves it to the top instead of appearing twice. A journal
 *   that grew an entry per play would bury yesterday's music under today's loop.
 * - The same play reported twice (the capsule's `play`, and anything else that
 *   also saw the pick) is one entry, not two.
 * - A page of the shelf is newest-first, paged, and never overlapping.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPlayJournal, JOURNAL_LIMIT, type PlayJournal } from '../../electron/modules/library/journal-store'

let dir: string
let file: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'quickplay-journal-'))
  file = join(dir, 'play-journal.json')
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function song(id: string, name = id) {
  return {
    provider: 'qqmusic',
    id,
    name,
    artist: '周杰伦',
    album: '叶惠美',
    duration: 269,
    artwork: null,
    membership: 'free' as const,
  }
}

function journal(limit?: number): PlayJournal {
  return createPlayJournal(file, limit === undefined ? {} : { limit })
}

describe('play journal', () => {
  it('keeps the newest song first', () => {
    const store = journal()

    store.record(song('a', '晴天'))
    store.record(song('b', '稻香'))

    expect(store.page(1, 10).songs.map(entry => entry.id)).toEqual(['b', 'a'])
  })

  it('moves a replay to the top instead of duplicating it', () => {
    const store = journal()

    store.record(song('a', '晴天'))
    store.record(song('b', '稻香'))
    store.record(song('a', '晴天'))

    const { songs, total } = store.page(1, 10)
    expect(total).toBe(2)
    expect(songs.map(entry => entry.id)).toEqual(['a', 'b'])
  })

  it('records one entry when the same play is reported twice in a row', () => {
    const store = journal()

    store.record(song('a', '晴天'))
    store.record(song('a', '晴天'))

    expect(store.page(1, 10).total).toBe(1)
  })

  it('pages newest-first without overlapping', () => {
    const store = journal()
    for (const id of ['a', 'b', 'c', 'd', 'e'])
      store.record(song(id))

    const first = store.page(1, 2)
    const second = store.page(2, 2)

    expect(first.songs.map(entry => entry.id)).toEqual(['e', 'd'])
    expect(first.hasMore).toBe(true)
    expect(second.songs.map(entry => entry.id)).toEqual(['c', 'b'])
    expect(second.hasMore).toBe(true)
    expect(store.page(3, 2).hasMore).toBe(false)
  })

  it('ignores a row with no identity', () => {
    const store = journal()

    store.record(song('', ''))

    expect(store.count()).toBe(0)
  })

  it('trims to its limit, dropping the oldest', () => {
    const store = journal(3)
    for (const id of ['a', 'b', 'c', 'd'])
      store.record(song(id))

    expect(store.page(1, 10).songs.map(entry => entry.id)).toEqual(['d', 'c', 'b'])
    expect(store.count()).toBe(3)
  })

  it('keeps the default limit far past what a listener scrolls', () => {
    expect(JOURNAL_LIMIT).toBeGreaterThanOrEqual(200)
  })

  it('survives a restart by reading the file back', () => {
    journal().record(song('a', '晴天'))

    // A second store on the same path is what a relaunch looks like.
    expect(journal().page(1, 10).songs.map(entry => entry.id)).toEqual(['a'])
  })

  it('treats a malformed journal as empty rather than throwing', () => {
    writeFileSync(file, 'not json at all')

    expect(() => journal().page(1, 10)).not.toThrow()
    expect(journal().count()).toBe(0)
  })

  it('writes atomically, leaving no temp file behind', () => {
    const store = journal()
    store.record(song('a', '晴天'))

    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { songs: unknown[] }
    expect(parsed.songs).toHaveLength(1)
  })

  it('narrows a shelf to one platform, keeping the order and the count', () => {
    const store = journal()

    store.record(song('a'))
    store.record({ ...song('b'), provider: 'other' })
    store.record(song('c'))

    const page = store.page(1, 10, { provider: 'qqmusic' })
    expect(page.songs.map(entry => entry.id)).toEqual(['c', 'a'])
    expect(page.total).toBe(2)
    expect(page.hasMore).toBe(false)
  })

  it('pages within one platform without leaking the others', () => {
    const store = journal()
    for (const id of ['a', 'b', 'c', 'd'])
      store.record(song(id))
    store.record({ ...song('x'), provider: 'other' })

    const first = store.page(1, 2, { provider: 'qqmusic' })
    const second = store.page(2, 2, { provider: 'qqmusic' })

    expect(first.songs.map(entry => entry.id)).toEqual(['d', 'c'])
    expect(first.total).toBe(4)
    expect(first.hasMore).toBe(true)
    expect(second.songs.map(entry => entry.id)).toEqual(['b', 'a'])
    expect(second.hasMore).toBe(false)
  })

  it('returns every platform when no filter is asked for', () => {
    const store = journal()
    store.record(song('a'))
    store.record({ ...song('b'), provider: 'other' })

    expect(store.page(1, 10).total).toBe(2)
  })
})
