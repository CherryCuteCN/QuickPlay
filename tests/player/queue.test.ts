/**
 * Queue cursor rules.
 *
 * Repeat and shuffle live here rather than in the engine, so this is where the
 * edge cases belong: an empty queue, `repeat: 'one'` being handled by the
 * element (not the queue), and shuffle keeping the active track at the head.
 */

import { describe, expect, it } from 'vitest'
import { createQueue } from '../../packages/player/src/engine/queue'
import type { PlayerTrack } from '../../packages/player/src/model/state'

function track(id: string): PlayerTrack {
  return {
    id,
    provider: 'qqmusic',
    name: id,
    artist: '',
    album: '',
    duration: 180,
    url: `https://example.test/${id}.mp3`,
    artwork: null,
  }
}

function ids(queue: { current(): PlayerTrack | null }): string | null {
  return queue.current()?.id ?? null
}

describe('createQueue', () => {
  it('starts empty at index -1', () => {
    const queue = createQueue()
    expect(queue.index).toBe(-1)
    expect(queue.current()).toBeNull()
    expect(queue.next()).toBeNull()
    expect(queue.previous()).toBeNull()
  })

  it('replace moves the cursor to the requested start', () => {
    const queue = createQueue()
    queue.replace([track('a'), track('b'), track('c')], 1)
    expect(queue.index).toBe(1)
    expect(ids(queue)).toBe('b')
  })

  it('replace clamps an out-of-range start', () => {
    const queue = createQueue()
    queue.replace([track('a'), track('b')], 9)
    expect(queue.index).toBe(1)
    queue.replace([track('a')], -5)
    expect(queue.index).toBe(0)
  })

  it('stops at the end when repeat is off', () => {
    const queue = createQueue()
    queue.replace([track('a'), track('b')])
    expect(queue.next()?.id).toBe('b')
    expect(queue.next()).toBeNull()
  })

  it('wraps when repeat is all', () => {
    const queue = createQueue({ repeat: 'all' })
    queue.replace([track('a'), track('b')])
    queue.next()
    expect(queue.next()?.id).toBe('a')
  })

  it('keeps the cursor on the active track when repeat is one', () => {
    const queue = createQueue({ repeat: 'one' })
    queue.replace([track('a'), track('b')], 1)
    // repeat "one" governs advancing, so next() stays put. A manual previous()
    // still walks back — the engine only treats repeat one as auto-repeat.
    expect(queue.next()?.id).toBe('b')
    expect(queue.previous()?.id).toBe('a')
  })

  it('skips past the active track under repeat one', () => {
    const queue = createQueue({ repeat: 'one' })
    queue.replace([track('a'), track('b'), track('c')], 0)
    // A pressed "next" is a listener's request, not the auto-advance rule, so
    // single-loop must not swallow it.
    expect(queue.skip()?.id).toBe('b')
    expect(queue.skip()?.id).toBe('c')
    expect(queue.skip()).toBeNull()
  })

  it('previous wraps to the tail only under repeat all', () => {
    const off = createQueue()
    off.replace([track('a'), track('b')])
    expect(off.previous()).toBeNull()

    const all = createQueue({ repeat: 'all' })
    all.replace([track('a'), track('b')])
    expect(all.previous()?.id).toBe('b')
  })

  it('remove keeps the cursor on the same logical track', () => {
    const queue = createQueue()
    queue.replace([track('a'), track('b'), track('c')], 2)
    queue.remove('a')
    expect(ids(queue)).toBe('c')
  })

  it('remove of the active track clamps the cursor', () => {
    const queue = createQueue()
    queue.replace([track('a'), track('b')], 1)
    queue.remove('b')
    expect(ids(queue)).toBe('a')
  })

  it('removing the last track empties the queue', () => {
    const queue = createQueue()
    queue.replace([track('a')])
    queue.remove('a')
    expect(queue.index).toBe(-1)
    expect(queue.tracks).toHaveLength(0)
  })

  it('shuffle never skips the active track', () => {
    const queue = createQueue({ shuffle: true })
    queue.replace([track('a'), track('b'), track('c'), track('d')], 2)
    // Whatever the permutation, the first step forward must not be the track
    // that is already playing.
    expect(queue.next()?.id).not.toBe('c')
  })

  it('disabling shuffle restores sequential order', () => {
    const queue = createQueue({ shuffle: true })
    queue.replace([track('a'), track('b'), track('c')], 0)
    queue.setShuffle(false)
    expect(queue.next()?.id).toBe('b')
    expect(queue.next()?.id).toBe('c')
  })

  it('append keeps the cursor and extends the list', () => {
    const queue = createQueue()
    queue.replace([track('a')])
    queue.append([track('b'), track('c')])
    expect(queue.tracks).toHaveLength(3)
    expect(ids(queue)).toBe('a')
    expect(queue.next()?.id).toBe('b')
  })

  it('jump clamps to bounds', () => {
    const queue = createQueue()
    queue.replace([track('a'), track('b')])
    expect(queue.jump(99)?.id).toBe('b')
    expect(queue.jump(-1)?.id).toBe('a')
  })

  it('clear resets everything', () => {
    const queue = createQueue()
    queue.replace([track('a'), track('b')], 1)
    queue.clear()
    expect(queue.tracks).toHaveLength(0)
    expect(queue.index).toBe(-1)
    expect(queue.current()).toBeNull()
  })
})
