/**
 * The listener's own playback level.
 *
 * This is a gain on our stream, not the machine's output level: the system
 * slider can stay at 100% while QuickPlay plays quietly, and moving the system
 * volume never changes what the app was set to. A player needs the two separate
 * — the app level is the one a listener trims per album, the system level is
 * what the headphones or the room needs.
 *
 * Level and mute persist together. A player that forgets it was muted replays
 * the next launch at full volume with no warning, which is the kind of thing a
 * listener notices at 2 a.m. — so the saved pair is read at construction, before
 * the first stream is attached.
 */

export const VOLUME_STORAGE_KEY = 'quickplay-volume'

/**
 * One nudge, in gain.
 *
 * 5% is small enough that a wheel tick feels like a trim rather than a jump,
 * and large enough that twenty ticks cross the whole range.
 */
export const VOLUME_STEP = 0.05

/** Which icon a control should paint for a level. */
export type VolumeTier = 'muted' | 'low' | 'medium' | 'high'

export interface VolumeState {
  /** Gain applied to the stream, 0..1. Still the saved level while muted. */
  volume: number
  muted: boolean
}

/** The slice of `localStorage` this module needs, so tests can pass a plain object. */
export interface VolumeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface VolumePreferenceOptions {
  /** Level to start at. Ignored when `storage` holds a saved pair. */
  initial?: Partial<VolumeState>
  /** Persists the choice. Defaults to `localStorage` when one exists. */
  storage?: VolumeStorage | null
  /** Key the choice is saved under. */
  storageKey?: string
}

export interface VolumePreference {
  /** The level playback should use. Replaced (not mutated) on every change. */
  get(): VolumeState
  /** Sets the gain, 0..1. Out-of-range and non-finite values are clamped. */
  set(volume: number): void
  /**
   * Applies a level written by an external mixer (the OS media panel).
   *
   * Those surfaces expose one `Volume` property and no mute, so a panel showing
   * 0 for a muted app cannot tell the two apart. Raising it above 0 therefore
   * clears mute: the listener dragged a slider up expecting sound, and leaving
   * them muted would make the control look dead.
   */
  setExternal(volume: number): void
  setMuted(muted: boolean): void
  /** Flips mute without losing the level. */
  toggleMuted(): void
  /**
   * Moves the level by `step`, clamped to 0..1.
   *
   * Raising the level also unmutes, because a slider that moves while nothing
   * is heard reads as a broken control rather than as a muted one.
   */
  nudge(step?: number): void
  /** Subscribes to level changes. Returns an unsubscribe function. */
  subscribe(listener: (state: VolumeState) => void): () => void
}

/**
 * Coerces anything into a usable gain.
 *
 * Called on saved values too, so a corrupted entry degrades to `fallback`
 * instead of handing `NaN` to the audio element — where it would silently mute
 * playback with no error anyone could trace.
 */
export function clampVolume(value: unknown, fallback = 1): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return fallback
  return Math.min(Math.max(value, 0), 1)
}

/** Reads the saved level and mute flag; null when missing or unreadable. */
export function readSavedVolume(
  storage: VolumeStorage | null,
  key = VOLUME_STORAGE_KEY,
): VolumeState | null {
  if (!storage)
    return null
  try {
    const raw = storage.getItem(key)
    if (!raw)
      return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object')
      return null
    const record = parsed as Record<string, unknown>
    if (typeof record.volume !== 'number')
      return null
    return { volume: clampVolume(record.volume), muted: record.muted === true }
  }
  catch {
    return null
  }
}

/**
 * The icon tier for a level.
 *
 * Mute wins over the stored gain: a muted player at 80% must show a crossed
 * speaker, or the control claims sound that is not coming out.
 */
export function volumeTier(state: VolumeState): VolumeTier {
  if (state.muted || state.volume <= 0)
    return 'muted'
  if (state.volume < 0.34)
    return 'low'
  if (state.volume < 0.67)
    return 'medium'
  return 'high'
}

function defaultStorage(): VolumeStorage | null {
  if (typeof localStorage === 'undefined')
    return null
  try {
    return localStorage
  }
  catch {
    // Private mode or a blocked origin: the level simply does not persist.
    return null
  }
}

export function createVolumePreference(options: VolumePreferenceOptions = {}): VolumePreference {
  const storage = options.storage === undefined ? defaultStorage() : options.storage
  const key = options.storageKey ?? VOLUME_STORAGE_KEY
  const saved = readSavedVolume(storage, key)
  let state: VolumeState = saved ?? {
    volume: clampVolume(options.initial?.volume),
    muted: options.initial?.muted === true,
  }
  const listeners = new Set<(state: VolumeState) => void>()

  function commit(next: VolumeState): void {
    if (next.volume === state.volume && next.muted === state.muted)
      return
    state = next
    try {
      storage?.setItem(key, JSON.stringify(state))
    }
    catch {
      // Quota or private mode: the session still uses the new level.
    }
    for (const listener of listeners) listener(state)
  }

  return {
    get: () => state,
    set(volume) {
      commit({ ...state, volume: clampVolume(volume, state.volume) })
    },
    setExternal(volume) {
      const next = clampVolume(volume, state.volume)
      commit({ volume: next, muted: next > 0 ? false : state.muted })
    },
    setMuted(muted) {
      commit({ ...state, muted: muted === true })
    },
    toggleMuted() {
      commit({ ...state, muted: !state.muted })
    },
    nudge(step = VOLUME_STEP) {
      const volume = clampVolume(state.volume + step, state.volume)
      // Only a nudge *up* unmutes. Lowering the level while muted is how a
      // listener sets the level they want before turning sound back on, so
      // unmuting there would defeat the mute.
      const unmute = step > 0 && volume > 0
      commit({ volume, muted: unmute ? false : state.muted })
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
