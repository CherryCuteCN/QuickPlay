// Shared by the lyrics overlay, the player capsule, and the Electron main
// process. No DOM, Node, or Electron imports: both typechecks have to accept it.

/** Smallest lyric type, in CSS pixels. Below this the line stops being a lyric. */
export const LYRIC_FONT_MIN = 18
/** Largest lyric type. Past this the floating window stops reading as a caption. */
export const LYRIC_FONT_MAX = 64
/** The size a fresh overlay opens at. */
export const LYRIC_FONT_DEFAULT = 34
/** How far one press of the size buttons moves the type. */
export const LYRIC_FONT_STEP = 2

export interface LyricDisplayOptions {
  showTranslation: boolean
  showRomanization: boolean
}

export const LYRIC_DISPLAY_DEFAULTS: Readonly<LyricDisplayOptions> = {
  showTranslation: true,
  showRomanization: false,
}
/**
 * The typeface a fresh overlay opens with: the app's own face, inherited from the
 * document rather than named here, so the card follows `font.css` instead of
 * pinning a family name that a future restyle would leave behind.
 */
export const LYRIC_FONT_FAMILY_DEFAULT = ''
/** Longest font-family list the card accepts. A stack, not a stylesheet. */
export const LYRIC_FONT_FAMILY_LIMIT = 120
/**
 * The family name a chosen font *file* is registered under.
 *
 * A file's internal family name cannot be trusted — it is frequently the
 * designer's working title, and two files can claim the same one — so the file is
 * always installed under this fixed private name and referenced by it. That also
 * makes switching files a matter of replacing one `@font-face` rule.
 */
export const LYRIC_FACE_FAMILY = 'QuickPlay Lyric Face'
/** Font file extensions the picker accepts. */
export const LYRIC_FACE_EXTENSIONS = ['.ttf', '.otf', '.woff', '.woff2'] as const
/** Largest font file the card will take. Bigger than this is a variable font nobody needs. */
export const LYRIC_FACE_FILE_LIMIT = 32 * 1024 * 1024
/** Longest file name echoed back to the renderers for display. */
export const LYRIC_FACE_NAME_LIMIT = 80
/**
 * The app's own face, as a CSS value the card appends to its list.
 *
 * A variable reference rather than the families themselves: `font.css` defines it
 * once, so the card's floor and `html`'s own face cannot drift apart. When nothing
 * at all is chosen the card returns no list and simply inherits `html` — this is the
 * floor for the case where something *is* chosen and has to be able to fail.
 */
export const APP_FACE_VARIABLE = 'var(--qp-app-face)'

/** A stored font file handed to a renderer to register as a `FontFace`. */
export interface LyricFaceFile {
  /** The font's bytes, transferred rather than copied. */
  data: ArrayBuffer
}

/** What the picker reports back to the settings page. */
export interface LyricFacePick {
  /** The chosen file's name, or null when nothing was adopted. */
  name: string | null
  /** Set when a file was chosen but refused, so the page can explain why. */
  rejected: 'too-large' | null
}

const ID_PATTERN = /^[0-9A-Za-z]+$/
const TEXT_LIMIT = 256
const PROVIDER_LIMIT = 32
/**
 * What a font-family list may contain: family names (any script), spaces, commas,
 * hyphens, underscores, dots (some macOS faces are named `.SFNS` style), and the
 * quotes a name with a space needs. A semicolon or a `{` cannot appear, so the value
 * can only ever be a family list.
 */
const FAMILY_PATTERN = /^[\p{L}\p{N}\s,'"_.-]+$/u
/** A day. Longer than any track, short enough to reject a garbage clock. */
const TIME_LIMIT = 60 * 60 * 24

/**
 * Where playback is, as the capsule reports it.
 *
 * The overlay is its own renderer, so it cannot read the audio element. This is
 * the sample it interpolates from: `position` was true at `at`, and while
 * `playing` is set the overlay advances the clock itself instead of waiting for
 * the next tick.
 */
export interface LyricClock {
  /** Provider id the song belongs to, e.g. `qqmusic`. */
  provider: string
  /** Provider song id. */
  id: string
  /** Track title, painted while the sheet is still loading. */
  name: string
  /** Playhead in seconds at {@link at}. */
  position: number
  /** Track length in seconds, 0 when the player does not know it yet. */
  duration: number
  playing: boolean
  /** `Date.now()` when `position` was sampled. */
  at: number
}

/** What both windows need to paint the lyrics button and the overlay chrome. */
export interface LyricWindowState extends LyricDisplayOptions {
  /** The overlay is on screen (or on its way there). */
  open: boolean
  /**
   * Clicks pass through the overlay, except the unlock control while the
   * pointer is on it. The capsule can still unlock it too.
   */
  locked: boolean
  /** Current lyric type, in CSS pixels, already clamped. */
  fontSize: number
  /** Current lyric face, as a CSS font-family list; empty means "inherit the app face". */
  fontFamily: string
  /**
   * The name of an installed font *file*, or empty when none is installed.
   *
   * A file and a family stack are two mechanisms, and the card uses both: the file
   * (when present) is registered under {@link LYRIC_FACE_FAMILY} and put first in
   * the face list, with the stack kept behind it so a font that fails to load still
   * leaves a readable line.
   */
  faceFile: string
}

/**
 * The family list the card actually paints: an installed file first, then the
 * listener's own stack, then the app's face as the floor.
 *
 * The floor is what makes a broken file harmless. A `FontFace` that failed to load
 * registers no family at all, so `"QuickPlay Lyric Face"` simply matches nothing;
 * CSS then walks the rest of the list. Without a floor that walk ends at the
 * browser's default (a serif on macOS), which is not the app's face and looks like
 * the setting broke the card. `var(--qp-app-face)` is the same value `html` uses, so
 * the card lands on exactly what a fresh install paints.
 *
 * `fontFamily` may already name {@link LYRIC_FACE_FAMILY} — the settings page writes
 * it that way so its preview matches the card — so a duplicate is collapsed instead
 * of being listed twice.
 */
export function lyricFontStack(state: Pick<LyricWindowState, 'fontFamily' | 'faceFile'>): string {
  const parts = sanitizeLyricFontFamily(state.fontFamily)
    .split(',')
    .map(part => part.trim())
    .filter(part => part.length > 0
      && part !== LYRIC_FACE_FAMILY
      && part !== `"${LYRIC_FACE_FAMILY}"`
      && part !== `'${LYRIC_FACE_FAMILY}'`)
  const stack = state.faceFile.length === 0
    ? parts
    : [`"${LYRIC_FACE_FAMILY}"`, ...parts]
  // Nothing chosen at all: hand back an empty string so the card inherits `html`,
  // which is already the app face. Appending the variable here would be equivalent
  // but would stop the card following any future change to that inheritance.
  if (stack.length === 0)
    return ''
  return [...stack, APP_FACE_VARIABLE].join(', ')
}

export function clampLyricFont(value: number): number {
  if (!Number.isFinite(value))
    return LYRIC_FONT_DEFAULT
  const stepped = Math.round(value / LYRIC_FONT_STEP) * LYRIC_FONT_STEP
  return Math.min(LYRIC_FONT_MAX, Math.max(LYRIC_FONT_MIN, stepped))
}

/**
 * Trims a font-family list to something the card may paint.
 *
 * Empty is a real value — it means "whatever the document already sets" — so an
 * unusable string falls back to it rather than to a hard-coded family name. The
 * value is only ever a family list: quotes and commas pass, semicolons and braces
 * (which could smuggle a second declaration) do not.
 *
 * An over-long or mis-quoted list is rejected rather than repaired. Truncating it
 * could cut a quoted name in half, and an unbalanced quote would drop the whole
 * declaration at paint time — silently, and only for the listener who pasted it.
 */
export function sanitizeLyricFontFamily(value: unknown): string {
  if (typeof value !== 'string')
    return LYRIC_FONT_FAMILY_DEFAULT
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > LYRIC_FONT_FAMILY_LIMIT)
    return LYRIC_FONT_FAMILY_DEFAULT
  if (!FAMILY_PATTERN.test(trimmed) || !balancedQuotes(trimmed))
    return LYRIC_FONT_FAMILY_DEFAULT
  return trimmed
}

function balancedQuotes(value: string): boolean {
  let single = 0
  let double = 0
  for (const char of value) {
    if (char === '"')
      double += 1
    else if (char === '\'')
      single += 1
  }
  return single % 2 === 0 && double % 2 === 0
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, TEXT_LIMIT) : ''
}

/** Structural check for a clock arriving over IPC from the capsule. */
export function isLyricClock(value: unknown): value is LyricClock {
  if (!value || typeof value !== 'object')
    return false
  const body = value as Record<string, unknown>
  if (typeof body.provider !== 'string' || body.provider.length === 0 || body.provider.length > PROVIDER_LIMIT)
    return false
  if (typeof body.id !== 'string' || !ID_PATTERN.test(body.id))
    return false
  if (text(body.name).trim().length === 0)
    return false
  if (typeof body.position !== 'number' || !Number.isFinite(body.position) || body.position < 0 || body.position > TIME_LIMIT)
    return false
  if (typeof body.duration !== 'number' || !Number.isFinite(body.duration) || body.duration < 0 || body.duration > TIME_LIMIT)
    return false
  if (typeof body.playing !== 'boolean')
    return false
  if (typeof body.at !== 'number' || !Number.isFinite(body.at))
    return false
  return true
}

/** Structural check for the overlay state the main process broadcasts. */
export function isLyricWindowState(value: unknown): value is LyricWindowState {
  if (!value || typeof value !== 'object')
    return false
  const body = value as Record<string, unknown>
  return typeof body.open === 'boolean'
    && typeof body.locked === 'boolean'
    && typeof body.fontSize === 'number'
    && Number.isFinite(body.fontSize)
    && typeof body.fontFamily === 'string'
    && typeof body.faceFile === 'string'
    && typeof body.showTranslation === 'boolean'
    && typeof body.showRomanization === 'boolean'
}
