/**
 * How playback continues once a track ends.
 *
 * Three modes, deliberately in the order a single control walks them: play the
 * queue once and stop, loop the queue, loop one song. That order is also what
 * makes a one-button control legible — every press moves one step right, and
 * the glyph says which step it is on.
 *
 * The choice is a preference, not queue state: a listener sets "repeat one"
 * once and expects it to survive a restart and the next song. It is saved the
 * same way the level and the quality rung are, so a launch mid-album never
 * silently drops back to "stop at the end".
 */

export const REPEAT_STORAGE_KEY = 'quickplay-repeat-mode'

/**
 * The order the control cycles through.
 *
 * `off` first because it is the honest default: nothing was asked for, so
 * playback stops when the queue runs out.
 */
export const REPEAT_CYCLE = ['off', 'all', 'one'] as const

export type RepeatMode = (typeof REPEAT_CYCLE)[number]

/** The slice of `localStorage` this module needs, so tests can pass a plain object. */
export interface RepeatStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface RepeatPreferenceOptions {
  /** Mode to start at. Ignored when `storage` holds a saved one. */
  initial?: RepeatMode
  /** Persists the choice. Defaults to `localStorage` when one exists. */
  storage?: RepeatStorage | null
  /** Key the choice is saved under. */
  storageKey?: string
}

export interface RepeatPreference {
  /** The mode playback should use. */
  get(): RepeatMode
  /** Sets the mode. Unrecognised values are ignored rather than persisted. */
  set(mode: RepeatMode): void
  /**
   * Moves `step` modes along the cycle (negative walks back) and returns the
   * mode it landed on, so a single button can drive it.
   */
  next(step?: number): RepeatMode
  /** Subscribes to mode changes. Returns an unsubscribe function. */
  subscribe(listener: (mode: RepeatMode) => void): () => void
}

/** Whether a value is one of the modes this player understands. */
export function isRepeatMode(value: unknown): value is RepeatMode {
  return typeof value === 'string' && (REPEAT_CYCLE as readonly string[]).includes(value)
}

/**
 * Steps around the cycle, wrapping at both ends.
 *
 * Wrapping matters for a compact control: without it the button would stick on
 * "repeat one" and the listener could never get back to plain playback without
 * a menu.
 */
export function nextRepeatMode(mode: RepeatMode, step = 1): RepeatMode {
  const length = REPEAT_CYCLE.length
  const from = REPEAT_CYCLE.indexOf(mode)
  const shifted = (from + step) % length
  return REPEAT_CYCLE[(shifted + length) % length]!
}

/** Reads the saved mode; null when missing or unrecognisable. */
export function readSavedRepeat(
  storage: RepeatStorage | null,
  key = REPEAT_STORAGE_KEY,
): RepeatMode | null {
  if (!storage)
    return null
  try {
    const raw = storage.getItem(key)
    return isRepeatMode(raw) ? raw : null
  }
  catch {
    return null
  }
}

function defaultStorage(): RepeatStorage | null {
  if (typeof localStorage === 'undefined')
    return null
  try {
    return localStorage
  }
  catch {
    // Private mode or a blocked origin: the mode simply does not persist.
    return null
  }
}

export function createRepeatPreference(options: RepeatPreferenceOptions = {}): RepeatPreference {
  const storage = options.storage === undefined ? defaultStorage() : options.storage
  const key = options.storageKey ?? REPEAT_STORAGE_KEY
  const saved = readSavedRepeat(storage, key)
  let mode: RepeatMode = saved ?? (isRepeatMode(options.initial) ? options.initial : 'off')
  const listeners = new Set<(mode: RepeatMode) => void>()

  function commit(next: RepeatMode): void {
    if (next === mode)
      return
    mode = next
    try {
      storage?.setItem(key, mode)
    }
    catch {
      // Quota or private mode: the session still uses the new mode.
    }
    for (const listener of listeners) listener(mode)
  }

  return {
    get: () => mode,
    set(next) {
      if (isRepeatMode(next))
        commit(next)
    },
    next(step = 1) {
      commit(nextRepeatMode(mode, step))
      return mode
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
