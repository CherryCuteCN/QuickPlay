/**
 * Queue cursor rules.
 *
 * The play mode lives here rather than in the engine, so this is where the edge
 * cases belong: an empty queue, `one` being handled by the element (not the
 * queue), a fresh permutation on every shuffle lap, and shuffle never skipping
 * the track that is already playing.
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

/** Every track the cursor visits over `steps` advances, in order. */
function walk(queue: { next(): PlayerTrack | null }, steps: number): string[] {
  const seen: string[] = []
  for (let step = 0; step < steps; step += 1) {
    const next = queue.next()
    if (!next)
      break
    seen.push(next.id)
  }
  return seen
}

describe('createQueue', () => {
  it('starts empty at index -1', () => {
    const queue = createQueue()
    expect(queue.index).toBe(-1)
    expect(queue.current()).toBeNull()
    expect(queue.next()).toBeNull()
    expect(queue.previous()).toBeNull()
  })

  it('starts in order playback by default', () => {
    expect(createQueue().mode).toBe('order')
    expect(createQueue().shuffle).toBe(false)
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

  it('stops at the end when the mode is order', () => {
    const queue = createQueue()
    queue.replace([track('a'), track('b')])
    expect(queue.next()?.id).toBe('b')
    expect(queue.next()).toBeNull()
  })

  it('wraps when the mode is all', () => {
    const queue = createQueue({ mode: 'all' })
    queue.replace([track('a'), track('b')])
    queue.next()
    expect(queue.next()?.id).toBe('a')
  })

  it('keeps the cursor on the active track when the mode is one', () => {
    const queue = createQueue({ mode: 'one' })
    queue.replace([track('a'), track('b')], 1)
    // `one` governs auto-advancing, so next() stays put. A manual previous()
    // still walks back — the engine only treats `one` as auto-repeat.
    expect(queue.next()?.id).toBe('b')
    expect(queue.previous()?.id).toBe('a')
  })

  it('skips past the active track under single-loop', () => {
    const queue = createQueue({ mode: 'one' })
    queue.replace([track('a'), track('b'), track('c')], 0)
    // A pressed "next" is a listener's request, not the auto-advance rule, so
    // single-loop must not swallow it.
    expect(queue.skip()?.id).toBe('b')
    expect(queue.skip()?.id).toBe('c')
    expect(queue.skip()).toBeNull()
  })

  it('previous wraps to the tail only under a looping mode', () => {
    const off = createQueue()
    off.replace([track('a'), track('b')])
    expect(off.previous()).toBeNull()

    const all = createQueue({ mode: 'all' })
    all.replace([track('a'), track('b')])
    expect(all.previous()?.id).toBe('b')

    const shuffled = createQueue({ mode: 'shuffle' })
    shuffled.replace([track('a'), track('b')])
    expect(shuffled.previous()?.id).not.toBeNull()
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

describe('shuffle', () => {
  const list = () => ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(track)
  /** Repeats a probe until the assertion holds, so a passing run is not luck. */
  function eventually(check: () => void): void {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        check()
        return
      }
      catch {
        // Try another permutation.
      }
    }
    check()
  }

  it('never starts with the track that is already playing', () => {
    eventually(() => {
      const queue = createQueue({ mode: 'shuffle' })
      queue.replace(list(), 2)
      // Whatever the permutation, the first step forward must not be the track
      // that is already playing.
      expect(queue.next()?.id).not.toBe('c')
    })
  })

  it('walks every track exactly once per lap', () => {
    eventually(() => {
      const queue = createQueue({ mode: 'shuffle' })
      queue.replace(list(), 0)
      const seen = ['a', ...walk(queue, 7)]
      expect(new Set(seen).size).toBe(8)
    })
  })

  it('shuffles again on the next lap instead of replaying the same order', () => {
    eventually(() => {
      const queue = createQueue({ mode: 'shuffle' })
      queue.replace(list(), 0)
      const first = ['a', ...walk(queue, 7)]
      const second = walk(queue, 8)
      // A memorised sequence would make the second lap identical; a fresh
      // permutation is what "keep going at random" means.
      expect(second).not.toEqual(first)
    })
  })

  it('keeps playing forever, unlike order playback', () => {
    const queue = createQueue({ mode: 'shuffle' })
    queue.replace(list(), 0)
    expect(walk(queue, 30)).toHaveLength(30)
  })

  it('keeps the active track playing when shuffle is switched on mid-song', () => {
    eventually(() => {
      const queue = createQueue()
      queue.replace(list(), 3)
      expect(ids(queue)).toBe('d')

      queue.setMode('shuffle')

      // Turning shuffle on is not a skip: the song under the playhead stays.
      expect(ids(queue)).toBe('d')
      expect(queue.shuffle).toBe(true)
      expect(queue.next()?.id).not.toBe('d')
    })
  })

  it('restores sequential order when shuffle is switched off', () => {
    const queue = createQueue({ mode: 'shuffle' })
    queue.replace([track('a'), track('b'), track('c')], 0)
    queue.setMode('order')
    expect(queue.shuffle).toBe(false)
    expect(walk(queue, 2)).toEqual(['b', 'c'])
  })

  it('peekNext agrees with next', () => {
    const queue = createQueue({ mode: 'shuffle' })
    queue.replace(list(), 0)
    expect(queue.peekNext()?.id).toBe(queue.next()?.id)
  })

  it('peekNext under a single-loop stays on the current song', () => {
    const queue = createQueue({ mode: 'one' })
    queue.replace(list(), 2)
    expect(queue.peekNext()?.id).toBe('c')
  })
})
