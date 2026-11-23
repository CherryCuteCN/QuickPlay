/**
 * Audio quality selection for the player.
 *
 * The vocabulary lives in `@quickplay/providers` so the catalog, the shell, and
 * the playback engine all speak one ladder. This module is the player's side of
 * that contract: it holds the listener's chosen level, decides what to ask a
 * provider for, and remembers what a stream actually turned out to be.
 *
 * A request is not a promise. A free account asking for lossless gets 320 kbps,
 * and the engine must still report the truth — so every resolution carries both
 * the requested level and the delivered one.
 */

import {
  audioQualities,
  DEFAULT_AUDIO_QUALITY,
  isAudioQuality,
  normalizeAudioQuality,
  type AudioQuality,
} from '@quickplay/providers/quality'

/** What the engine asked for and what it got back. */
export interface QualityOutcome {
  /** Level the listener had selected. */
  requested: AudioQuality
  /** Level of the stream that actually arrived. */
  delivered: AudioQuality
  /** Nominal bitrate of the delivered stream in kbps, null when unknown. */
  bitrateKbps: number | null
  /** Container of the delivered stream, e.g. `mp3`, `flac`. */
  format: string | null
  /** Levels the provider said were reachable for this track, best first. */
  available: AudioQuality[]
}

/**
 * Resolves a media url for a track at a level.
 *
 * Implementations live in the host (the Electron main process holds the
 * credential), so this package only needs the promise's shape.
 */
export type ResolveQuality = (
  trackId: string,
  quality: AudioQuality,
) => Promise<{
  url: string
  delivered: AudioQuality
  bitrateKbps: number | null
  format: string | null
  available: AudioQuality[]
} | null>

export interface QualityPreferenceOptions {
  /** Level to start at. Ignored when `storage` has a saved value. */
  initial?: AudioQuality
  /** Persists the choice. Defaults to `localStorage` when one exists. */
  storage?: QualityStorage | null
  /** Key the choice is saved under. */
  storageKey?: string
}

/** The slice of `localStorage` this module needs, so tests can pass a plain object. */
export interface QualityStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export const QUALITY_STORAGE_KEY = 'quickplay-audio-quality'

export interface QualityPreference {
  /** The level playback should ask for. */
  get(): AudioQuality
  /** Changes the level. Takes effect on the next resolution, not mid-stream. */
  set(quality: AudioQuality): void
  /** True when the listener picked a level instead of inheriting the default. */
  isExplicit(): boolean
  /** Subscribes to level changes. Returns an unsubscribe function. */
  subscribe(listener: (quality: AudioQuality) => void): () => void
}

function defaultStorage(): QualityStorage | null {
  if (typeof localStorage === 'undefined')
    return null
  try {
    return localStorage
  }
  catch {
    // Private mode or a blocked origin: the choice simply does not persist.
    return null
  }
}

/**
 * Reads the saved level.
 *
 * Anything unrecognised falls back to the default rather than throwing, because
 * this runs during startup and a corrupted value must not break playback.
 */
export function readSavedQuality(
  storage: QualityStorage | null,
  key = QUALITY_STORAGE_KEY,
): AudioQuality | null {
  if (!storage)
    return null
  try {
    return normalizeAudioQuality(storage.getItem(key))
  }
  catch {
    return null
  }
}

export function createQualityPreference(options: QualityPreferenceOptions = {}): QualityPreference {
  const storage = options.storage === undefined ? defaultStorage() : options.storage
  const key = options.storageKey ?? QUALITY_STORAGE_KEY
  const saved = readSavedQuality(storage, key)
  let quality: AudioQuality = saved ?? (isAudioQuality(options.initial) ? options.initial : DEFAULT_AUDIO_QUALITY)
  let explicit = saved !== null || isAudioQuality(options.initial)
  const listeners = new Set<(quality: AudioQuality) => void>()

  return {
    get: () => quality,
    set(next) {
      const normalized = normalizeAudioQuality(next)
      if (!normalized || normalized === quality)
        return
      quality = normalized
      explicit = true
      try {
        storage?.setItem(key, normalized)
      }
      catch {
        // Quota or private mode: the session still uses the new level.
      }
      for (const listener of listeners) listener(quality)
    },
    isExplicit: () => explicit,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/**
 * Picks the best level to ask for when the listener has no preference.
 *
 * Preferring the highest level a track can reach means a premium account simply
 * gets the best master, while a free account degrades through the provider's own
 * ladder instead of requesting something it can never stream.
 */
export function preferredQuality(available: readonly AudioQuality[]): AudioQuality {
  for (const quality of [...audioQualities].reverse()) {
    if (available.includes(quality))
      return quality
  }
  return DEFAULT_AUDIO_QUALITY
}

/** Human-facing label key for a level; UI layers map it onto a translation. */
export function qualityLabel(quality: AudioQuality): string {
  return quality
}

/** Normalizes any provider tier name or native code the caller has lying around. */
export function toAudioQuality(value: unknown, fallback: AudioQuality = DEFAULT_AUDIO_QUALITY): AudioQuality {
  return normalizeAudioQuality(value) ?? fallback
}
