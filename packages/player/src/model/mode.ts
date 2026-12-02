/**
 * How playback moves through the queue.
 *
 * Four modes, deliberately in the order a single control walks them: play the
 * queue once and stop, loop the queue, loop one song, shuffle. That order is
 * also what makes a one-button control legible — every press moves one step
 * right, and the glyph says which step it is on.
 *
 * Shuffle is a mode here rather than a switch beside the loop modes. A listener
 * picks one way for playback to continue; two independent controls (loop ×
 * random) produce six combinations of which only four mean anything, and the
 * two that do not — "random, then stop" and "random without a loop" — are the
 * pair the listener can never tell apart from the other four at a glance.
 *
 * The choice is a preference, not queue state: a listener sets "shuffle" once
 * and expects it to survive a restart and the next song. It is saved the same
 * way the level and the quality rung are, so a launch mid-album never silently
 * drops back to "stop at the end".
 */

export const MODE_STORAGE_KEY = 'quickplay-play-mode'

/**
 * Where the two-state vocabulary this replaced saved its choice.
 *
 * Read once as a fallback so an upgrade does not throw away a listener's
 * "loop one". Never written: the new vocabulary is the only thing saved from
 * here on.
 */
export const LEGACY_REPEAT_STORAGE_KEY = 'quickplay-repeat-mode'

/**
 * The order the control cycles through.
 *
 * `order` first because it is the honest default: nothing was asked for, so
 * playback stops when the queue runs out.
 */
export const PLAY_MODE_CYCLE = ['order', 'all', 'one', 'shuffle'] as const

export type PlayMode = (typeof PLAY_MODE_CYCLE)[number]

/** The slice of `localStorage` this module needs, so tests can pass a plain object. */
export interface ModeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface ModePreferenceOptions {
  /** Mode to start at. Ignored when `storage` holds a saved one. */
  initial?: PlayMode
  /** Persists the choice. Defaults to `localStorage` when one exists. */
  storage?: ModeStorage | null
  /** Key the choice is saved under. */
  storageKey?: string
  /** Key the pre-shuffle vocabulary saved its choice under, read as a fallback. */
  legacyKey?: string
}

export interface ModePreference {
  /** The mode playback should use. */
  get(): PlayMode
  /** Sets the mode. Unrecognised values are ignored rather than persisted. */
  set(mode: PlayMode): void
  /**
   * Moves `step` modes along the cycle (negative walks back) and returns the
   * mode it landed on, so a single button can drive it.
   */
  next(step?: number): PlayMode
  /** Subscribes to mode changes. Returns an unsubscribe function. */
  subscribe(listener: (mode: PlayMode) => void): () => void
}

/** Whether a value is one of the modes this player understands. */
export function isPlayMode(value: unknown): value is PlayMode {
  return typeof value === 'string' && (PLAY_MODE_CYCLE as readonly string[]).includes(value)
}

/**
 * Whether playback keeps going when the queue runs out.
 *
 * Shuffle counts: a listener who asked for random wants more songs, not a stop
 * at the end of the first lap, and every player that has a random mode treats
 * another lap as the point of it.
 */
export function loops(mode: PlayMode): boolean {
  return mode === 'all' || mode === 'shuffle'
}

/** Whether the queue walks a shuffled order rather than its natural one. */
export function shuffles(mode: PlayMode): boolean {
  return mode === 'shuffle'
}

/**
 * What the queue's looping rule is under a mode, for surfaces that speak the
 * older vocabulary (a system panel's loop status, a saved preference).
 */
export function loopStatusOf(mode: PlayMode): 'off' | 'all' | 'one' {
  if (mode === 'one')
    return 'one'
  return loops(mode) ? 'all' : 'off'
}

/**
 * Steps around the cycle, wrapping at both ends.
 *
 * Wrapping matters for a compact control: without it the button would stick on
 * "shuffle" and the listener could never get back to plain playback without a
 * menu.
 */
export function nextPlayMode(mode: PlayMode, step = 1): PlayMode {
  const length = PLAY_MODE_CYCLE.length
  const from = PLAY_MODE_CYCLE.indexOf(mode)
  const shifted = (from + step) % length
  return PLAY_MODE_CYCLE[(shifted + length) % length]!
}

/**
 * Coerces a saved value into a mode.
 *
 * `off` is the word the previous vocabulary used for "play in order", so it is
 * translated rather than discarded — the listener's choice was real, only its
 * name changed.
 */
function parseMode(raw: string | null): PlayMode | null {
  if (raw === 'off')
    return 'order'
  return isPlayMode(raw) ? raw : null
}

/** Reads the saved mode; null when missing or unrecognisable. */
export function readSavedMode(
  storage: ModeStorage | null,
  key = MODE_STORAGE_KEY,
  legacyKey = LEGACY_REPEAT_STORAGE_KEY,
): PlayMode | null {
  if (!storage)
    return null
  try {
    const saved = parseMode(storage.getItem(key))
    if (saved)
      return saved
    // An upgrade from the loop-only vocabulary: the same physical choice, one
    // of whose words has since been renamed.
    return parseMode(storage.getItem(legacyKey))
  }
  catch {
    return null
  }
}

function defaultStorage(): ModeStorage | null {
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

export function createModePreference(options: ModePreferenceOptions = {}): ModePreference {
  const storage = options.storage === undefined ? defaultStorage() : options.storage
  const key = options.storageKey ?? MODE_STORAGE_KEY
  const legacyKey = options.legacyKey ?? LEGACY_REPEAT_STORAGE_KEY
  const saved = readSavedMode(storage, key, legacyKey)
  let mode: PlayMode = saved ?? (isPlayMode(options.initial) ? options.initial : 'order')
  const listeners = new Set<(mode: PlayMode) => void>()

  function commit(next: PlayMode): void {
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
      if (isPlayMode(next))
        commit(next)
    },
    next(step = 1) {
      commit(nextPlayMode(mode, step))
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
