/**
 * Play-mode preference.
 *
 * Two things here are silently destructive if wrong: a mode that does not
 * survive a restart (the listener set shuffle and the next launch stops at the
 * end of the song), and a cycle that sticks instead of wrapping (the button can
 * then never get back to plain playback). A third is specific to this
 * vocabulary: an upgrade must not throw away a "loop one" saved under the old
 * loop-only names.
 */

import { describe, expect, it, vi } from 'vitest'
import {
  createModePreference,
  isPlayMode,
  LEGACY_REPEAT_STORAGE_KEY,
  loopStatusOf,
  loops,
  MODE_STORAGE_KEY,
  nextPlayMode,
  PLAY_MODE_CYCLE,
  readSavedMode,
  shuffles,
} from '../../packages/player/src/model/mode'
import type { ModeStorage } from '../../packages/player/src/model/mode'

function memoryStorage(seed: Record<string, string> = {}) {
  const entries = new Map(Object.entries(seed))
  const writes: { key: string, value: string }[] = []
  const storage: ModeStorage = {
    getItem: key => entries.get(key) ?? null,
    setItem(key, value) {
      entries.set(key, value)
      writes.push({ key, value })
    },
  }
  return { storage, entries, writes }
}

describe('isPlayMode', () => {
  it('accepts exactly the modes the queue understands', () => {
    for (const mode of PLAY_MODE_CYCLE)
      expect(isPlayMode(mode)).toBe(true)
  })

  it('rejects anything else', () => {
    // `off` is the retired word for "play in order": stored data carries it, but
    // it is not a mode this vocabulary exposes.
    for (const value of ['', 'off', 'SHUFFLE', null, undefined, 1, {}])
      expect(isPlayMode(value)).toBe(false)
  })
})

describe('nextPlayMode', () => {
  it('walks order → all → one → shuffle → order', () => {
    expect(nextPlayMode('order')).toBe('all')
    expect(nextPlayMode('all')).toBe('one')
    expect(nextPlayMode('one')).toBe('shuffle')
    expect(nextPlayMode('shuffle')).toBe('order')
  })

  it('walks backwards without falling off the cycle', () => {
    expect(nextPlayMode('order', -1)).toBe('shuffle')
    expect(nextPlayMode('shuffle', -1)).toBe('one')
  })

  it('wraps for a step larger than the cycle', () => {
    expect(nextPlayMode('order', 4)).toBe('order')
    expect(nextPlayMode('all', 4)).toBe('all')
    // 1 + 5 = 6, which wraps to index 2 — the arithmetic must survive a step
    // bigger than the cycle, not just one extra turn.
    expect(nextPlayMode('all', 5)).toBe('one')
    expect(nextPlayMode('all', -5)).toBe('order')
  })
})

describe('mode predicates', () => {
  it('treats only the two looping modes as loops', () => {
    expect(loops('order')).toBe(false)
    expect(loops('one')).toBe(false)
    expect(loops('all')).toBe(true)
    expect(loops('shuffle')).toBe(true)
  })

  it('maps a mode onto the older loop vocabulary', () => {
    expect(loopStatusOf('order')).toBe('off')
    expect(loopStatusOf('all')).toBe('all')
    expect(loopStatusOf('one')).toBe('one')
    // A shuffled queue keeps playing, so a panel must not show "no loop".
    expect(loopStatusOf('shuffle')).toBe('all')
  })

  it('reports shuffle only for the shuffle mode', () => {
    for (const mode of PLAY_MODE_CYCLE)
      expect(shuffles(mode)).toBe(mode === 'shuffle')
  })
})

describe('readSavedMode', () => {
  it('reads a saved mode', () => {
    const { storage } = memoryStorage({ [MODE_STORAGE_KEY]: 'one' })
    expect(readSavedMode(storage)).toBe('one')
  })

  it('ignores a value the player does not understand', () => {
    const { storage } = memoryStorage({ [MODE_STORAGE_KEY]: 'sometimes' })
    expect(readSavedMode(storage)).toBeNull()
  })

  it('translates a mode saved by the loop-only vocabulary', () => {
    const one = memoryStorage({ [LEGACY_REPEAT_STORAGE_KEY]: 'one' })
    expect(readSavedMode(one.storage)).toBe('one')

    const all = memoryStorage({ [LEGACY_REPEAT_STORAGE_KEY]: 'all' })
    expect(readSavedMode(all.storage)).toBe('all')

    // `off` was the old name for plain playback.
    const off = memoryStorage({ [LEGACY_REPEAT_STORAGE_KEY]: 'off' })
    expect(readSavedMode(off.storage)).toBe('order')
  })

  it('prefers the current key over the legacy one', () => {
    const { storage } = memoryStorage({
      [MODE_STORAGE_KEY]: 'shuffle',
      [LEGACY_REPEAT_STORAGE_KEY]: 'one',
    })
    expect(readSavedMode(storage)).toBe('shuffle')
  })

  it('ignores a missing storage and a throwing one', () => {
    expect(readSavedMode(null)).toBeNull()
    expect(readSavedMode({
      getItem() {
        throw new Error('SecurityError')
      },
      setItem() {},
    })).toBeNull()
  })
})

describe('createModePreference', () => {
  it('starts in order playback when nothing is saved', () => {
    const { storage } = memoryStorage()
    expect(createModePreference({ storage }).get()).toBe('order')
  })

  it('restores the saved mode instead of the seed', () => {
    const { storage } = memoryStorage({ [MODE_STORAGE_KEY]: 'all' })
    const preference = createModePreference({ storage, initial: 'one' })
    expect(preference.get()).toBe('all')
  })

  it('seeds from `initial` when nothing is saved', () => {
    const { storage } = memoryStorage()
    expect(createModePreference({ storage, initial: 'shuffle' }).get()).toBe('shuffle')
  })

  it('persists and notifies on a step', () => {
    const { storage, writes } = memoryStorage()
    const preference = createModePreference({ storage })
    const seen: string[] = []
    preference.subscribe(mode => seen.push(mode))

    expect(preference.next()).toBe('all')
    expect(preference.next()).toBe('one')
    expect(preference.next()).toBe('shuffle')

    expect(seen).toEqual(['all', 'one', 'shuffle'])
    expect(writes.map(write => write.key)).toEqual([MODE_STORAGE_KEY, MODE_STORAGE_KEY, MODE_STORAGE_KEY])
    expect(writes[2]!.value).toBe('shuffle')
  })

  it('does not notify when the mode did not actually move', () => {
    const { storage } = memoryStorage({ [MODE_STORAGE_KEY]: 'one' })
    const preference = createModePreference({ storage })
    const listener = vi.fn()
    preference.subscribe(listener)

    preference.set('one')

    expect(listener).not.toHaveBeenCalled()
  })

  it('ignores a setter call with an unknown mode', () => {
    const { storage } = memoryStorage()
    const preference = createModePreference({ storage })

    // A corrupted payload must not be written back as the listener's choice.
    preference.set('sideways' as never)

    expect(preference.get()).toBe('order')
    expect(storage.getItem(MODE_STORAGE_KEY)).toBeNull()
  })

  it('keeps working when storage throws', () => {
    const storage: ModeStorage = {
      getItem: () => null,
      setItem() {
        throw new Error('QuotaExceededError')
      },
    }
    const preference = createModePreference({ storage })

    expect(() => preference.next()).not.toThrow()
    expect(preference.get()).toBe('all')
  })

  it('stops notifying after unsubscribe', () => {
    const { storage } = memoryStorage()
    const preference = createModePreference({ storage })
    const listener = vi.fn()
    preference.subscribe(listener)()

    preference.next()

    expect(listener).not.toHaveBeenCalled()
  })
})
