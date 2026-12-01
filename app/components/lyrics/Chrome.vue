<script setup lang="ts">
/**
 * The lyric card's chrome: the song title, the type-size stepper, the lock, and the
 * close button.
 *
 * Presentational, and it fades with the card: `.qp-lyrics-bar` is hidden until the
 * pointer is on an unlocked card, so nothing here is reachable while the words are
 * meant to be read rather than managed.
 */

import { LYRIC_FONT_MAX, LYRIC_FONT_MIN } from '#shared/lyrics'

defineProps<{
  songName: string
  fontSize: number
}>()

const emit = defineEmits<{
  step: [direction: -1 | 1]
  lock: []
  close: []
}>()

const { t } = useI18n()
</script>

<template>
  <header class="qp-lyrics-bar">
    <span class="qp-lyrics-song">{{ songName }}</span>
    <span class="qp-lyrics-tools">
      <button
        type="button"
        class="qp-lyrics-button"
        :aria-label="t('lyrics.smaller')"
        :disabled="fontSize <= LYRIC_FONT_MIN"
        @click="emit('step', -1)"
      >
        <UIcon name="i-lucide-minus" class="qp-lyrics-icon" />
      </button>
      <span class="qp-lyrics-size">{{ fontSize }}</span>
      <button
        type="button"
        class="qp-lyrics-button"
        :aria-label="t('lyrics.larger')"
        :disabled="fontSize >= LYRIC_FONT_MAX"
        @click="emit('step', 1)"
      >
        <UIcon name="i-lucide-plus" class="qp-lyrics-icon" />
      </button>
      <button
        type="button"
        class="qp-lyrics-button"
        :aria-label="t('lyrics.lock')"
        @click="emit('lock')"
      >
        <UIcon name="i-lucide-lock" class="qp-lyrics-icon" />
      </button>
      <button
        type="button"
        class="qp-lyrics-button"
        :aria-label="t('lyrics.close')"
        @click="emit('close')"
      >
        <UIcon name="i-lucide-x" class="qp-lyrics-icon" />
      </button>
    </span>
  </header>
</template>
