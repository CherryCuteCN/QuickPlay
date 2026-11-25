/**
 * The listener's own playback level.
 *
 * Two things here are easy to get wrong and impossible to notice until a
 * listener complains: a level that does not survive a restart, and a mute that
 * is forgotten so the next launch blasts at full volume. Both are pinned below,
 * along with the clamping that keeps a corrupted saved value from handing `NaN`
 * to the audio element.
 */

import { describe, expect, it, vi } from 'vitest'
import {
  clampVolume,
  createVolumePreference,
  readSavedVolume,
  VOLUME_STEP,
  VOLUME_STORAGE_KEY,
  volumeTier,
} from '../../packages/player/src/model/volume'
import type { VolumeStorage } from '../../packages/player/src/model/volume'

function memoryStorage(seed: Record<string, string> = {}) {
  const entries = new Map(Object.entries(seed))
  const writes: { key: string, value: string }[] = []
  const storage: VolumeStorage = {
    getItem: key => entries.get(key) ?? null,
    setItem(key, value) {
      entries.set(key, value)
      writes.push({ key, value })
    },
  }
  return { storage, entries, writes }
}

describe('clampVolume', () => {
  it('keeps values inside 0..1', () => {
    expect(clampVolume(0.5)).toBe(0.5)
    expect(clampVolume(-2)).toBe(0)
    expect(clampVolume(9)).toBe(1)
  })

  it('falls back for values that would poison the element', () => {
    // `NaN` assigned to `audio.volume` throws in the DOM and silently mutes a
    // stub, with nothing in the UI to explain it.
    expect(clampVolume(Number.NaN, 0.7)).toBe(0.7)
    expect(clampVolume('0.4', 0.7)).toBe(0.7)
    expect(clampVolume(null, 0.7)).toBe(0.7)
  })
})

describe('readSavedVolume', () => {
  it('reads a saved pair', () => {
    const { storage } = memoryStorage({
      [VOLUME_STORAGE_KEY]: JSON.stringify({ volume: 0.35, muted: true }),
    })
    expect(readSavedVolume(storage)).toEqual({ volume: 0.35, muted: true })
  })

  it('survives a corrupted entry', () => {
    const { storage } = memoryStorage({ [VOLUME_STORAGE_KEY]: '{not json' })
    expect(readSavedVolume(storage)).toBeNull()
  })

  it('rejects entries without a numeric level but keeps a usable one', () => {
    const { storage } = memoryStorage({ [VOLUME_STORAGE_KEY]: '{"muted":true}' })
    expect(readSavedVolume(storage)).toBeNull()

    const clamped = memoryStorage({ [VOLUME_STORAGE_KEY]: '{"volume":12}' })
    expect(readSavedVolume(clamped.storage)).toEqual({ volume: 1, muted: false })
  })

  it('ignores a missing storage', () => {
    expect(readSavedVolume(null)).toBeNull()
  })
})

describe('createVolumePreference', () => {
  it('starts at full volume when nothing is saved', () => {
    const { storage } = memoryStorage()
    expect(createVolumePreference({ storage }).get()).toEqual({ volume: 1, muted: false })
  })

  it('restores the saved level and mute, not the seed', () => {
    const { storage } = memoryStorage({
      [VOLUME_STORAGE_KEY]: JSON.stringify({ volume: 0.2, muted: true }),
    })
    const preference = createVolumePreference({ storage, initial: { volume: 0.9 } })
    expect(preference.get()).toEqual({ volume: 0.2, muted: true })
  })

  it('seeds from `initial` when nothing is saved', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage, initial: { volume: 0.45, muted: true } })
    expect(preference.get()).toEqual({ volume: 0.45, muted: true })
  })

  it('persists every change and notifies subscribers', () => {
    const { storage, writes } = memoryStorage()
    const preference = createVolumePreference({ storage })
    const seen: number[] = []
    preference.subscribe(state => seen.push(state.volume))

    preference.set(0.4)
    preference.setMuted(true)

    expect(seen).toEqual([0.4, 0.4])
    expect(preference.get()).toEqual({ volume: 0.4, muted: true })
    expect(writes.map(write => write.key)).toEqual([VOLUME_STORAGE_KEY, VOLUME_STORAGE_KEY])
    expect(JSON.parse(writes[1].value)).toEqual({ volume: 0.4, muted: true })
  })

  it('does not notify when the level did not actually move', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage })
    const listener = vi.fn()
    preference.subscribe(listener)

    preference.set(0.5)
    preference.set(0.5)

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('stops notifying after unsubscribe', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage })
    const listener = vi.fn()
    preference.subscribe(listener)()

    preference.set(0.3)
    expect(listener).not.toHaveBeenCalled()
  })

  it('replaces the state object rather than mutating it', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage })
    const before = preference.get()

    preference.set(0.6)
    // A caller that captured the old state must not see it change under it.
    expect(before.volume).toBe(1)
    expect(preference.get()).not.toBe(before)
  })

  it('clamps out-of-range writes', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage })

    preference.set(5)
    expect(preference.get().volume).toBe(1)
    preference.set(-1)
    expect(preference.get().volume).toBe(0)
  })

  it('nudges by one step and unmutes on the way up', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage, initial: { volume: 0.5 } })
    preference.setMuted(true)

    preference.nudge(VOLUME_STEP)

    expect(preference.get()).toEqual({ volume: 0.5 + VOLUME_STEP, muted: false })
  })

  it('nudges down without unmuting', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage, initial: { volume: 0.5 } })
    preference.setMuted(true)

    preference.nudge(-VOLUME_STEP)

    expect(preference.get()).toEqual({ volume: 0.45, muted: true })
  })

  it('clamps a nudge at the ends instead of overflowing', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage, initial: { volume: 0.98 } })

    preference.nudge(0.5)
    expect(preference.get().volume).toBe(1)

    preference.set(0.01)
    preference.nudge(-0.5)
    expect(preference.get().volume).toBe(0)
  })

  it('toggles mute without losing the level', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage, initial: { volume: 0.65 } })

    preference.toggleMuted()
    expect(preference.get()).toEqual({ volume: 0.65, muted: true })
    preference.toggleMuted()
    expect(preference.get()).toEqual({ volume: 0.65, muted: false })
  })

  it('unmutes when an external mixer raises the level', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage, initial: { volume: 0.5 } })
    preference.setMuted(true)

    // MPRIS has a single Volume property, so a panel drag upward is a request
    // for sound and must clear the mute the panel has no way to show.
    preference.setExternal(0.7)
    expect(preference.get()).toEqual({ volume: 0.7, muted: false })
  })

  it('stays muted when an external mixer reports zero', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage, initial: { volume: 0.5 } })
    preference.setMuted(true)

    // A panel echoing back "0" for a muted app must not be read as a new level
    // that then gets persisted over the listener's real one.
    preference.setExternal(0)
    expect(preference.get()).toEqual({ volume: 0, muted: true })
  })

  it('keeps a zero level as zero, since the slider is the mute', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage, initial: { volume: 0 } })
    preference.setMuted(true)

    // A slider at 0 is a deliberate silence, not a lost setting: unmuting must
    // not invent a level the listener never chose.
    preference.toggleMuted()
    expect(preference.get()).toEqual({ volume: 0, muted: false })
  })

  it('keeps a non-zero level when unmuted normally', () => {
    const { storage } = memoryStorage()
    const preference = createVolumePreference({ storage, initial: { volume: 0.55 } })
    preference.setMuted(true)

    preference.setMuted(false)
    expect(preference.get()).toEqual({ volume: 0.55, muted: false })
  })

  it('keeps working when storage throws', () => {
    const storage: VolumeStorage = {
      getItem: () => null,
      setItem() {
        throw new Error('QuotaExceededError')
      },
    }
    const preference = createVolumePreference({ storage })

    // A full quota must not break the control, only the persistence.
    expect(() => preference.set(0.3)).not.toThrow()
    expect(preference.get().volume).toBe(0.3)
  })
})

describe('volumeTier', () => {
  it('reports mute before the stored level', () => {
    // A muted player at 80% must show a crossed speaker, or the control claims
    // sound that is not coming out.
    expect(volumeTier({ volume: 0.8, muted: true })).toBe('muted')
    expect(volumeTier({ volume: 0, muted: false })).toBe('muted')
  })

  it('splits the range into three audible tiers', () => {
    expect(volumeTier({ volume: 0.2, muted: false })).toBe('low')
    expect(volumeTier({ volume: 0.5, muted: false })).toBe('medium')
    expect(volumeTier({ volume: 0.9, muted: false })).toBe('high')
  })
})
