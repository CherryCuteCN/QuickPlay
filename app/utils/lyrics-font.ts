// The faces the floating lyric card can be set in.
//
// Shared by the settings page (the picker) and anything that wants to name a
// face the same way. The stored value is always a CSS font-family *list* — the
// same string the overlay puts on its copy — so a listener on a machine without
// the first family still lands on something they can read.
//
// The empty stack is a real choice, not a missing one: it means "inherit the
// document's face", which is the app's own bundled font. That is the default so a
// fresh install follows `font.css` instead of pinning a family name here.

import { LYRIC_FONT_FAMILY_DEFAULT, sanitizeLyricFontFamily } from '#shared/lyrics'

export interface LyricFace {
  /** Stable id, used for the picker's `data-face` and the i18n key. */
  id: string
  /** The `font-family` list written to the card. Empty inherits the app face. */
  stack: string
}

/**
 * The presets, in the order the picker shows them.
 *
 * Each stack lists the macOS, Windows, and Linux name for the same idea, in that
 * order: the listener's own machine resolves the first it has and never sees the
 * rest. `sans-serif` / `serif` close every list so a machine with none of the
 * named families still gets the right category instead of the inherited default.
 *
 * There is no "rounded" preset: the app's own face is already a rounded typeface,
 * so the first row would be a second way to pick the same thing.
 */
export const LYRIC_FACES: readonly LyricFace[] = [
  { id: 'app', stack: LYRIC_FONT_FAMILY_DEFAULT },
  { id: 'sans', stack: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif' },
  { id: 'serif', stack: '"Songti SC", "SimSun", "Noto Serif SC", serif' },
  { id: 'kai', stack: '"Kaiti SC", "KaiTi", "STKaiti", serif' },
]

/** Where the picker draws its sample words: short enough to fit in a row. */
export const LYRIC_FACE_SAMPLE = '把故事唱给你听 Aa'

/**
 * The preset a stored stack belongs to, or null when it is the listener's own.
 *
 * Compared after {@link sanitizeLyricFontFamily} so a value that was trimmed on the
 * way through the native side still matches the preset it came from rather than
 * reading as a custom face.
 */
export function matchLyricFace(stack: string): LyricFace | null {
  const normalized = sanitizeLyricFontFamily(stack)
  return LYRIC_FACES.find(face => face.stack === normalized) ?? null
}
