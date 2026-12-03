/**
 * The lyrics overlay's host wiring.
 *
 * The overlay is its own renderer: the audio element lives in the capsule, so this
 * side only receives a clock sample and a sheet. Everything here is about that
 * boundary — asking for the sheet when the song changes, keeping the type size and
 * lock state in step with the capsule, and registering every listener before
 * announcing readiness so nothing the main process sends in reply is dropped.
 */

import type { LyricSourceLine } from '@quickplay/lyrics'
import {
  clampLyricFont,
  LYRIC_DISPLAY_DEFAULTS,
  LYRIC_FONT_DEFAULT,
  LYRIC_FONT_FAMILY_DEFAULT,
  LYRIC_FONT_STEP,
  lyricFontStack,
  type LyricClock,
} from '#shared/lyrics'
import { ensureLyricFace, invalidateLyricFace } from '~/utils/lyric-face-file'
import type { SheetStatus } from '~/composables/useLyricCard'

export function useLyricOverlay(options: {
  /** Loads the sheet for a sample's song. Null means the lookup failed. */
  fetchSheet: (provider: string, songId: string) => Promise<{ lines: LyricSourceLine[] } | null>
  /** The card appeared; the entrance animation belongs to the page. */
  onShown: () => void
  /** The card is going away; the exit animation belongs to the page. */
  onHidden: () => void
}) {
  const clock = shallowRef<LyricClock | null>(null)
  const lines = shallowRef<LyricSourceLine[]>([])
  const status = ref<SheetStatus>('idle')
  const fontSize = ref(LYRIC_FONT_DEFAULT)
  const display = shallowRef(LYRIC_DISPLAY_DEFAULTS)
  /**
   * The face, as a font-family list. Empty is a real value: the card inherits the
   * document's face, which is the app's own — so a fresh install has no face pinned
   * and follows `font.css`.
   */
  const fontFamily = ref(LYRIC_FONT_FAMILY_DEFAULT)
  /** The installed font file's name, or empty. Drives the CSS family list below. */
  const faceFile = ref('')
  /**
   * What the card actually paints: the installed file first, then the stack.
   *
   * A computed rather than a second ref so the two inputs cannot drift, and named
   * for what it is — the CSS value — rather than for where it came from.
   */
  const faceStack = computed(() => lyricFontStack({ fontFamily: fontFamily.value, faceFile: faceFile.value }))
  const locked = ref(false)
  const hot = ref(false)
  const duration = ref(0)

  /** Which sheet the current `lines` belongs to, so a repeat load is skipped. */
  let ticket = 0

  async function loadSheet(sample: LyricClock): Promise<void> {
    const current = ++ticket
    status.value = 'loading'
    // Asked by provider id rather than through a per-platform bridge: the overlay
    // knows which song is playing, and nothing about which platform serves it.
    const sheet = await options.fetchSheet(sample.provider, sample.id).catch(() => null)
    if (current !== ticket)
      return
    if (!clock.value || clock.value.id !== sample.id || clock.value.provider !== sample.provider)
      return
    if (!sheet) {
      lines.value = []
      status.value = 'failed'
      return
    }
    lines.value = sheet.lines
    status.value = lines.value.length === 0 ? 'empty' : 'ready'
  }

  /** Steps the type size, clamped, and tells the host to resize the window with it. */
  function stepFont(direction: -1 | 1): void {
    const next = clampLyricFont(fontSize.value + direction * LYRIC_FONT_STEP)
    if (next === fontSize.value)
      return
    fontSize.value = next
    window.quickplay?.lyrics.setFont(next)
    return
  }

  function setLocked(next: boolean): void {
    window.quickplay?.lyrics.lock(next)
  }

  function hide(): void {
    window.quickplay?.lyrics.hide()
  }

  const bridge = import.meta.client ? window.quickplay?.lyrics : undefined

  const offState = bridge?.onState((incoming) => {
    fontSize.value = incoming.fontSize
    display.value = {
      showTranslation: incoming.showTranslation,
      showRomanization: incoming.showRomanization,
    }
    fontFamily.value = incoming.fontFamily
    locked.value = incoming.locked
    // The name is all the overlay gets from the broadcast; the bytes arrive through
    // the face cue below. Re-registering here too would read the file twice for one
    // change — worse on the overlay, which is a separate renderer reading tens of
    // megabytes.
    if (incoming.faceFile !== faceFile.value)
      faceFile.value = incoming.faceFile
  })

  // The bytes can also change without the *name* changing — picking a second file
  // that happens to share a name, or clearing and re-picking the same one. That is
  // what the explicit signal is for.
  const offFace = bridge?.onFace(() => {
    invalidateLyricFace()
    void ensureLyricFace()
  })

  const offClock = bridge?.onClock((incoming) => {
    const previous = clock.value
    clock.value = incoming
    if (incoming.duration !== duration.value)
      duration.value = incoming.duration
    if (!previous || previous.provider !== incoming.provider || previous.id !== incoming.id)
      void loadSheet(incoming)
  })

  const offShown = bridge?.onShown(() => options.onShown())

  const offHidden = bridge?.onHidden(() => options.onHidden())

  const offHover = bridge?.onHover((value) => {
    hot.value = value
  })

  onScopeDispose(() => {
    offState?.()
    offFace?.()
    offClock?.()
    offShown?.()
    offHidden?.()
    offHover?.()
  })

  return {
    clock,
    lines,
    status,
    fontSize,
    display,
    fontFamily,
    faceFile,
    faceStack,
    locked,
    hot,
    duration,
    stepFont,
    setLocked,
    hide,
    /** Announces the overlay as listening, so the capsule starts sending clocks. */
    ready: () => bridge?.ready(),
  }
}
