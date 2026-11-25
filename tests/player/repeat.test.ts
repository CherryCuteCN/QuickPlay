/**
 * Repeat-mode preference.
 *
 * Two things here are silently destructive if wrong: a mode that does not
 * survive a restart (the listener set single-loop and the next launch stops at
 * the end of the song), and a cycle that sticks instead of wrapping (the button
 * can then never get back to plain playback).
 */

import { describe, expect, it, vi } from 'vitest'
import {
  createRepeatPreference,
  isRepeatMode,
  nextRepeatMode,
  readSavedRepeat,
  REPEAT_CYCLE,
  REPEAT_STORAGE_KEY,
} from '../../packages/player/src/model/repeat'
import type { RepeatStorage } from '../../packages/player/src/model/repeat'

function memoryStorage(seed: Record<string, string> = {}) {
  const entries = new Map(Object.entries(seed))
  const writes: { key: string, value: string }[] = []
  const storage: RepeatStorage = {
    getItem: key => entries.get(key) ?? null,
    setItem(key, value) {
      entries.set(key, value)
      writes.push({ key, value })
    },
  }
  return { storage, entries, writes }
}

describe('isRepeatMode', () => {
  it('accepts exactly the modes the queue understands', () => {
    for (const mode of REPEAT_CYCLE)
      expect(isRepeatMode(mode)).toBe(true)
  })

  it('rejects anything else', () => {
    for (const value of ['', 'shuffle', 'ONE', null, undefined, 1, {}])
      expect(isRepeatMode(value)).toBe(false)
  })
})

describe('nextRepeatMode', () => {
  it('walks order → all → one → order', () => {
    expect(nextRepeatMode('off')).toBe('all')
    expect(nextRepeatMode('all')).toBe('one')
    expect(nextRepeatMode('one')).toBe('off')
  })

  it('walks backwards without falling off the cycle', () => {
    expect(nextRepeatMode('off', -1)).toBe('one')
    expect(nextRepeatMode('one', -1)).toBe('all')
  })

  it('wraps for a step larger than the cycle', () => {
    expect(nextRepeatMode('off', 3)).toBe('off')
    expect(nextRepeatMode('all', 3)).toBe('all')
    // 1 + 4 = 5, which wraps to index 2 — the arithmetic must survive a step
    // bigger than the cycle, not just one extra turn.
    expect(nextRepeatMode('all', 4)).toBe('one')
    expect(nextRepeatMode('all', -4)).toBe('off')
  })
})

describe('readSavedRepeat', () => {
  it('reads a saved mode', () => {
    const { storage } = memoryStorage({ [REPEAT_STORAGE_KEY]: 'one' })
    expect(readSavedRepeat(storage)).toBe('one')
  })

  it('ignores a value the player does not understand', () => {
    const { storage } = memoryStorage({ [REPEAT_STORAGE_KEY]: 'sometimes' })
    expect(readSavedRepeat(storage)).toBeNull()
  })

  it('ignores a missing storage and a throwing one', () => {
    expect(readSavedRepeat(null)).toBeNull()
    expect(readSavedRepeat({
      getItem() {
        throw new Error('SecurityError')
      },
      setItem() {},
    })).toBeNull()
  })
})

describe('createRepeatPreference', () => {
  it('starts in order playback when nothing is saved', () => {
    const { storage } = memoryStorage()
    expect(createRepeatPreference({ storage }).get()).toBe('off')
  })

  it('restores the saved mode instead of the seed', () => {
    const { storage } = memoryStorage({ [REPEAT_STORAGE_KEY]: 'all' })
    const preference = createRepeatPreference({ storage, initial: 'one' })
    expect(preference.get()).toBe('all')
  })

  it('seeds from `initial` when nothing is saved', () => {
    const { storage } = memoryStorage()
    expect(createRepeatPreference({ storage, initial: 'one' }).get()).toBe('one')
  })

  it('persists and notifies on a step', () => {
    const { storage, writes } = memoryStorage()
    const preference = createRepeatPreference({ storage })
    const seen: string[] = []
    preference.subscribe(mode => seen.push(mode))

    expect(preference.next()).toBe('all')
    expect(preference.next()).toBe('one')

    expect(seen).toEqual(['all', 'one'])
    expect(writes.map(write => write.key)).toEqual([REPEAT_STORAGE_KEY, REPEAT_STORAGE_KEY])
    expect(writes[1]!.value).toBe('one')
  })

  it('does not notify when the mode did not actually move', () => {
    const { storage } = memoryStorage({ [REPEAT_STORAGE_KEY]: 'one' })
    const preference = createRepeatPreference({ storage })
    const listener = vi.fn()
    preference.subscribe(listener)

    preference.set('one')

    expect(listener).not.toHaveBeenCalled()
  })

  it('ignores a setter call with an unknown mode', () => {
    const { storage } = memoryStorage()
    const preference = createRepeatPreference({ storage })

    // A corrupted payload must not be written back as the listener's choice.
    preference.set('sideways' as never)

    expect(preference.get()).toBe('off')
    expect(storage.getItem(REPEAT_STORAGE_KEY)).toBeNull()
  })

  it('keeps working when storage throws', () => {
    const storage: RepeatStorage = {
      getItem: () => null,
      setItem() {
        throw new Error('QuotaExceededError')
      },
    }
    const preference = createRepeatPreference({ storage })

    expect(() => preference.next()).not.toThrow()
    expect(preference.get()).toBe('all')
  })

  it('stops notifying after unsubscribe', () => {
    const { storage } = memoryStorage()
    const preference = createRepeatPreference({ storage })
    const listener = vi.fn()
    preference.subscribe(listener)()

    preference.next()

    expect(listener).not.toHaveBeenCalled()
  })
})
