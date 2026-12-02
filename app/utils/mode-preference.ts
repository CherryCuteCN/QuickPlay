// The one play mode for the whole renderer.
//
// Same reasoning as `volume-preference.ts`: the mode the capsule paints and the
// mode the engine's `ended` handler obeys must be one object. Two independently
// constructed preferences would both read `localStorage`, look identical, and
// then never notify each other — the button would say "shuffle" while the queue
// stopped at the end of the track. This module owns the single instance.

import { createModePreference, type ModePreference } from '@quickplay/player'

let preference: ModePreference | null = null

/**
 * The shared play-mode preference.
 *
 * Created lazily because the module is also imported during prerender, where
 * there is no `localStorage`; the player package degrades to an in-memory value
 * in that case.
 */
export function modePreference(): ModePreference {
  preference ??= createModePreference()
  return preference
}
