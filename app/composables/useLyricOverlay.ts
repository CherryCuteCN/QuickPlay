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
import { clampLyricFont, LYRIC_FONT_DEFAULT, LYRIC_FONT_STEP, type LyricClock } from '#shared/lyrics'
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
    locked.value = incoming.locked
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
