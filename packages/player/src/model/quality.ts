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
 *
 * It also carries the platform's *tier menu*: the provider probes each tier for
 * the current song and says which ones exist, which ones this account may
 * stream, and which plan each locked one costs. That menu is what a quality
 * picker renders — a locked row with "VIP" beside it, not a silently failing
 * option.
 */

import {
  audioQualities,
  cycleAudioQuality,
  DEFAULT_AUDIO_QUALITY,
  isAudioQuality,
  normalizeAudioQuality,
  reachableQualities,
  type AudioQuality,
  type QualityOffer,
} from '@quickplay/providers/quality'

/** What the engine asked for and what it got back. */
export interface QualityOutcome {
  /** Level the listener had selected. */
  requested: AudioQuality
  /** Level of the stream that actually arrived. */
  delivered: AudioQuality
  /**
   * Platform tier id of the delivered stream, e.g. `hires`.
   *
   * The shared rung is too coarse to identify a row: a platform can ship several
   * masters that all read as lossless-ish, and a picker matching by rung would
   * light up more than one. Null when the provider did not say.
   */
  deliveredTierId: string | null
  /** Nominal bitrate of the delivered stream in kbps, null when unknown. */
  bitrateKbps: number | null
  /** Container of the delivered stream, e.g. `mp3`, `flac`. */
  format: string | null
  /** Levels the provider said were reachable for this track, best first. */
  available: AudioQuality[]
  /**
   * The platform's full tier menu for this track, best first.
   *
   * Every row says whether the master carries the tier, whether this account
   * may stream it, and which plan it needs — so a picker can show the tiers the
   * listener cannot have instead of hiding them. Empty when the provider does
   * not describe its tiers.
   */
  tiers: QualityOffer[]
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
  /** Platform tier id of the delivered stream, when the provider names one. */
  deliveredTierId?: string | null
  bitrateKbps: number | null
  format: string | null
  available: AudioQuality[]
  tiers?: QualityOffer[]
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
 * gets the best file, while a free account degrades through the provider's own
 * ladder instead of requesting something it can never stream.
 *
 * The spatial mix is skipped here on purpose: it is a *different mix*, not just
 * a better file, and it plays wrong (or silently downsamples) on equipment
 * without a surround path. It stays a deliberate choice in the picker, not the
 * default.
 */
export function preferredQuality(available: readonly AudioQuality[]): AudioQuality {
  const ladder = [...audioQualities].reverse().filter(quality => quality !== 'atmos')
  for (const quality of ladder) {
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

/**
 * The rungs a picker may offer for a track: best first, playable only.
 *
 * Falls back to the whole ladder when the provider described no tiers, because
 * a provider that does not say what exists cannot be second-guessed — the
 * resolution itself still degrades safely.
 */
export function selectableQualities(tiers: readonly QualityOffer[]): AudioQuality[] {
  const playable = reachableQualities(tiers)
  return playable.length > 0 ? playable : [...audioQualities].reverse()
}

/** The tier row for one rung, when the platform described it. */
export function tierOfQuality(tiers: readonly QualityOffer[], quality: AudioQuality): QualityOffer | null {
  return tiers.find(tier => tier.quality === quality) ?? null
}

/**
 * The label to paint beside the current stream.
 *
 * Prefers the platform's own name for the delivered tier ("SQ 无损") over the
 * generic ladder word, since that is the string a QQ Music listener recognises.
 */
export function deliveredLabel(outcome: QualityOutcome | null): string | null {
  if (!outcome)
    return null
  const tier = tierOfQuality(outcome.tiers, outcome.delivered)
  if (tier)
    return tier.label
  return outcome.bitrateKbps ? `${outcome.bitrateKbps} kbps` : null
}

/**
 * Steps to the next playable rung for the current track.
 *
 * Wraps at both ends, so a compact control can walk 流畅 → 标准 → 高品质 →
 * 无损 → Hi-Res → 臻品母带 → 流畅 with one button instead of opening a menu.
 */
export function nextQuality(
  tiers: readonly QualityOffer[],
  current: AudioQuality,
  step = 1,
): AudioQuality {
  return cycleAudioQuality(selectableQualities(tiers), current, step)
}
