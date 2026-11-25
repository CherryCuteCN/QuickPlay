// The one playback level for the whole renderer.
//
// Same reasoning as `quality-preference.ts`: the capsule, the settings page, and
// the engine must drive one level. Two independently constructed preferences
// would both read `localStorage` at startup, look identical, and then never
// notify each other — a slider in settings would leave the capsule's slider
// where it was. This module owns the single instance every surface imports.

import { createVolumePreference, type VolumePreference } from '@quickplay/player'

let preference: VolumePreference | null = null

/**
 * The shared level preference.
 *
 * Created lazily because the module is also imported during prerender, where
 * there is no `localStorage`; the player package degrades to an in-memory value
 * in that case.
 */
export function volumePreference(): VolumePreference {
  preference ??= createVolumePreference()
  return preference
}
