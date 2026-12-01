<script setup lang="ts">
/**
 * The capsule's transport row: previous, play/pause, next, repeat, volume,
 * lyrics, close.
 *
 * Two buttons are conditional on there being a track — repeat and volume — and
 * that is a hydration constraint, not a layout choice: both glyphs come from the
 * saved preference, which the prerendered HTML cannot know, so painting them
 * before hydration would mismatch. An empty pill has nothing to repeat or trim
 * anyway.
 */

import type { VolumeTier } from '@quickplay/player'

const props = defineProps<{
  hasTrack: boolean
  playing: boolean
  failure: boolean
  /** Current level tier, already resolved to a glyph. */
  volumeTier: VolumeTier
  repeatIcon: string
  repeatLabel: string
  repeatActive: boolean
  volumeOpen: boolean
  lyricsOpen: boolean
  lyricsLocked: boolean
  lyricsLabel: string
}>()

const emit = defineEmits<{
  previous: []
  togglePlayback: []
  next: []
  cycleRepeat: []
  openVolume: []
  lyrics: []
  hide: []
}>()

const { t } = useI18n()

/** Icon for the current level; mute swaps in the crossed speaker. */
const VOLUME_ICONS = {
  muted: 'i-lucide-volume-x',
  low: 'i-lucide-volume-1',
  medium: 'i-lucide-volume-2',
  high: 'i-lucide-volume-2',
} as const

const volumeIcon = computed(() => VOLUME_ICONS[props.volumeTier])
</script>

<template>
  <span class="qp-capsule-controls">
    <button
      type="button"
      class="qp-capsule-button"
      :aria-label="t('player.previous')"
      :disabled="!hasTrack"
      @click="emit('previous')"
    >
      <UIcon name="i-lucide-skip-back" class="qp-capsule-icon" />
    </button>
    <button
      type="button"
      class="qp-capsule-button is-primary"
      :aria-label="playing ? t('player.pause') : t('player.play')"
      :disabled="!hasTrack || failure"
      @click="emit('togglePlayback')"
    >
      <!-- Both glyphs are stacked and cross-faded rather than swapped: a one-frame
           icon change is the most-read transition on the pill, and it should read
           as a press, not a flicker. -->
      <span class="qp-capsule-glyph" aria-hidden="true">
        <Transition name="qp-glyph">
          <UIcon
            v-if="playing"
            key="pause"
            name="i-lucide-pause"
            class="qp-capsule-icon"
          />
          <UIcon
            v-else
            key="play"
            name="i-lucide-play"
            class="qp-capsule-icon is-play"
          />
        </Transition>
      </span>
    </button>
    <button
      type="button"
      class="qp-capsule-button"
      :aria-label="t('player.next')"
      :disabled="!hasTrack"
      @click="emit('next')"
    >
      <UIcon name="i-lucide-skip-forward" class="qp-capsule-icon" />
    </button>
    <!-- One button walks order → queue loop → single loop. The glyph is the state,
         so there is no menu to open: the mode the listener ends up in is visible
         at a glance beside the transport. -->
    <button
      v-if="hasTrack"
      type="button"
      class="qp-capsule-button is-repeat"
      :class="repeatActive ? 'is-active' : ''"
      :aria-label="repeatLabel"
      :aria-pressed="repeatActive"
      :title="repeatLabel"
      @click="emit('cycleRepeat')"
    >
      <UIcon :name="repeatIcon" class="qp-capsule-icon" />
    </button>
    <button
      v-if="hasTrack"
      type="button"
      class="qp-capsule-button"
      :aria-label="t('player.volume.open')"
      :aria-expanded="volumeOpen"
      @click="emit('openVolume')"
    >
      <UIcon :name="volumeIcon" class="qp-capsule-icon" />
    </button>
    <button
      type="button"
      class="qp-capsule-button is-lyrics"
      :class="lyricsOpen ? 'is-active' : ''"
      :aria-label="lyricsLabel"
      :aria-pressed="lyricsOpen"
      :title="lyricsLabel"
      @click="emit('lyrics')"
    >
      <UIcon
        :name="lyricsOpen && lyricsLocked ? 'i-lucide-lock' : 'i-lucide-captions'"
        class="qp-capsule-icon"
      />
    </button>
    <button
      type="button"
      class="qp-capsule-button is-quiet"
      :aria-label="t('player.close')"
      @click="emit('hide')"
    >
      <UIcon name="i-lucide-x" class="qp-capsule-icon" />
    </button>
  </span>
</template>
