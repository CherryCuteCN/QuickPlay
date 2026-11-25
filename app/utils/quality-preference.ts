// The one quality preference for the whole renderer.
//
// The settings page and the playback engine must agree on the selected level —
// changing it in settings has to affect the stream that is already playing, and
// changing it from the capsule has to show up in settings. Two independently
// constructed preferences would look identical (both read `localStorage`) yet
// never notify each other, so this module owns the single instance and every
// surface imports it.

import { createQualityPreference, type QualityPreference } from '@quickplay/player'

let preference: QualityPreference | null = null

/**
 * The shared preference.
 *
 * Created lazily because the module is imported during prerender too, where
 * there is no `localStorage`; the player package already degrades to an
 * in-memory value in that case.
 */
export function qualityPreference(): QualityPreference {
  preference ??= createQualityPreference()
  return preference
}
