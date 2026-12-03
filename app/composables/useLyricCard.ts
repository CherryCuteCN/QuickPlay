/**
 * What the lyric card is showing, derived from the clock and the sheet.
 *
 * The card renders one of three modes — a lyric line, the waiting dots, or a
 * message — and this module decides which, plus everything the template needs to
 * paint it. All of it is computed from two inputs (the sample and the lines), so the
 * component never branches on a phase itself.
 */

import {
  glyphsOf,
  timelineFromLyrics,
  type LyricGlyph,
  type LyricPlayhead,
  type LyricSourceLine,
} from '@quickplay/lyrics'
import type { LyricClock, LyricDisplayOptions } from '#shared/lyrics'

export type SheetStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'failed'

export type CardMode = 'message' | 'line' | 'dots'

export function useLyricCard(input: {
  clock: Ref<LyricClock | null>
  lines: Ref<LyricSourceLine[]>
  status: Ref<SheetStatus>
  duration: Ref<number>
  playhead: Ref<LyricPlayhead>
  display: Readonly<Ref<LyricDisplayOptions>>
}) {
  const { t } = useI18n()

  const timeline = computed(() => timelineFromLyrics(input.lines.value, {
    duration: input.duration.value > 0 ? input.duration.value : null,
  }))

  const frameIndex = computed(() => input.playhead.value.frame?.index ?? -1)

  const mode = computed<CardMode>(() => {
    if (!input.clock.value || input.status.value !== 'ready')
      return 'message'
    const head = input.playhead.value
    // An interlude and a long rest are the same look: the line has left, and the
    // indicator is what the sheet is showing. The package already decided which.
    if (head.phase === 'dots' || !head.frame || head.frame.kind !== 'line')
      return 'dots'
    return 'line'
  })

  const tokens = computed(() => (mode.value === 'line' ? input.playhead.value.frame?.tokens ?? [] : []))

  /**
   * Every token cut into the pieces motion moves through.
   *
   * Computed here rather than inside the frame loop because it only changes when the
   * line does. One glyph for a Han character, one per letter for a Latin word, so a
   * uniform walk covers both without the view branching on language — and because the
   * sweep advances by pixels, a wide character is crossed more slowly than a narrow
   * letter without any counting at all.
   */
  const glyphs = computed<LyricGlyph[][]>(() => tokens.value.map(token => glyphsOf(token)))

  const translation = computed(() => (
    mode.value === 'line' && input.display.value.showTranslation ? input.playhead.value.frame?.translation ?? '' : ''
  ))
  const romanization = computed(() => (
    mode.value === 'line' && input.display.value.showRomanization ? input.playhead.value.frame?.romanization ?? '' : ''
  ))

  const message = computed(() => {
    if (!input.clock.value || input.status.value === 'idle')
      return t('lyrics.idle')
    if (input.status.value === 'loading')
      return t('lyrics.loading')
    if (input.status.value === 'failed')
      return t('lyrics.failed')
    return t('lyrics.empty')
  })

  /** What a screen reader announces: the line being sung, or why there is none. */
  const spoken = computed(() => {
    if (mode.value === 'line')
      return [input.playhead.value.frame?.text, romanization.value, translation.value].filter(Boolean).join('\n')
    if (mode.value === 'message')
      return message.value
    return ''
  })

  const songName = computed(() => input.clock.value?.name || t('lyrics.title'))

  return {
    timeline,
    frameIndex,
    mode,
    tokens,
    glyphs,
    translation,
    romanization,
    message,
    spoken,
    songName,
  }
}

export type LyricCard = ReturnType<typeof useLyricCard>
