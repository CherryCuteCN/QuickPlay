/**
 * Turning the caller's partial options into the numbers the planner reads.
 *
 * One place decides a default, so the planner never repeats `?? 1.6` and a
 * change to a default is a one-line edit rather than a hunt.
 */

import type { LyricTimingOptions } from './model'

/** Every option the planner needs, with the caller's overrides applied. */
export interface Timing {
  minLine: number
  localWindow: number
  restAt: number
  lingering: number
  /** Track length, or null when the caller does not know it. */
  duration: number | null
  /** A forced delivery rate in beats per second, or null to measure the song. */
  rate: number | null
}

/** The defaults, kept named so documentation and code cannot drift apart. */
export const TIMING_DEFAULTS = {
  minLine: 0.45,
  localWindow: 3,
  restAt: 4,
  lingering: 1.6,
} as const

export function resolveTiming(options: LyricTimingOptions = {}): Timing {
  return {
    minLine: options.minLine ?? TIMING_DEFAULTS.minLine,
    localWindow: options.localWindow ?? TIMING_DEFAULTS.localWindow,
    restAt: options.restAt ?? TIMING_DEFAULTS.restAt,
    lingering: options.lingering ?? TIMING_DEFAULTS.lingering,
    duration: options.duration && options.duration > 0 ? options.duration : null,
    rate: options.rate ?? null,
  }
}
