<script setup lang="ts">
/**
 * The capsule's level slider.
 *
 * It trims QuickPlay's own stream, so the machine's output volume stays where the
 * room needs it — that separation is the whole point of this control, and it is
 * why a native `<input type="range">` is used rather than the system mixer.
 *
 * A native range already handles drag, click-to-jump, and every keyboard and
 * assistive-technology contract, which a painted track would have to reimplement
 * badly. Styling is in `player.css`.
 */

import type { VolumeTier } from '@quickplay/player'

const props = defineProps<{
  percent: number
  muted: boolean
  tier: VolumeTier
}>()

const emit = defineEmits<{
  'update:percent': [value: number]
  toggleMute: []
  close: []
}>()

const { t } = useI18n()

const VOLUME_ICONS = {
  muted: 'i-lucide-volume-x',
  low: 'i-lucide-volume-1',
  medium: 'i-lucide-volume-2',
  high: 'i-lucide-volume-2',
} as const

const volumeIcon = computed(() => VOLUME_ICONS[props.tier])
</script>

<template>
  <div
    class="qp-capsule-sheet"
    role="group"
    :aria-label="t('player.volume.title')"
    @click.self="emit('close')"
  >
    <div class="qp-capsule-sheet-head">
      <span class="qp-capsule-sheet-title">{{ t('player.volume.title') }}</span>
      <button
        type="button"
        class="qp-capsule-sheet-close"
        :aria-label="t('player.volume.close')"
        @click="emit('close')"
      >
        <UIcon name="i-lucide-x" class="qp-capsule-icon" />
      </button>
    </div>

    <div class="qp-capsule-volume">
      <button
        type="button"
        class="qp-capsule-volume-mute"
        :class="muted ? 'is-muted' : ''"
        :aria-label="muted ? t('player.volume.unmute') : t('player.volume.mute')"
        :aria-pressed="muted"
        @click="emit('toggleMute')"
      >
        <UIcon :name="volumeIcon" class="qp-capsule-icon" />
      </button>

      <input
        :value="percent"
        type="range"
        class="qp-capsule-volume-range"
        min="0"
        max="100"
        step="1"
        :aria-label="t('player.volume.level')"
        :aria-valuetext="`${percent}%`"
        :style="{ '--qp-level': `${percent}%` }"
        @input="emit('update:percent', Number(($event.target as HTMLInputElement).value))"
      >
      <span class="qp-capsule-volume-value">{{ percent }}%</span>
    </div>

    <p class="qp-capsule-sheet-note">
      {{ t('player.volume.hint') }}
    </p>
  </div>
</template>
