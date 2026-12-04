<script setup lang="ts">
/**
 * The capsule's cover and copy: artwork, title, source tag, quality chip, and the
 * status line with the clock.
 *
 * Presentational only. The cross-fades live here because they are properties of
 * these two elements: the cover dissolves rather than blinking, and the halo
 * behind it is the same artwork blurred, so the pill changes colour with the song
 * instead of cutting between two palettes.
 */

defineProps<{
  cover: string | undefined
  title: string
  hasTrack: boolean
  provider: string
  providerLabel: string
  /** Current quality label, already resolved to something readable. */
  qualityLabel: string
  /** A plan shortfall: the chip turns amber. */
  qualityDegraded: boolean
  qualityOpen: boolean
  statusText: string
  elapsed: string
  total: string
}>()

const emit = defineEmits<{
  coverError: []
  openQuality: []
}>()

const { t } = useI18n()
</script>

<template>
  <span class="qp-capsule-cover">
    <!-- The leaving cover stays in the flow (absolutely stacked), so one artwork
         dissolves into the next instead of blinking. -->
    <Transition name="qp-cover">
      <img
        v-if="cover"
        :key="cover"
        :src="cover"
        alt=""
        draggable="false"
        decoding="async"
        @error="emit('coverError')"
      >
    </Transition>
    <UIcon v-if="!cover" name="i-lucide-music" class="qp-capsule-cover-icon" aria-hidden="true" />
  </span>

  <span class="qp-capsule-copy">
    <span class="qp-capsule-headline">
      <span class="qp-capsule-title">{{ title }}</span>
      <!-- Source and level are one cluster, hugging the title. Pushing either of
           them toward the transport made a short title look stranded and turned
           the level chip into a stray button. -->
      <span v-if="hasTrack" class="qp-capsule-tags">
        <span v-if="providerLabel" class="qp-capsule-badge">
          <span v-if="provider === 'qqmusic' || provider === 'netease'" class="qp-capsule-mark" aria-hidden="true">
            <ProviderIcon :provider="provider" />
          </span>
          <span>{{ providerLabel }}</span>
        </span>
        <button
          type="button"
          class="qp-capsule-quality"
          :class="qualityDegraded ? 'is-degraded' : ''"
          :aria-label="t('player.quality.open')"
          :aria-expanded="qualityOpen"
          @click="emit('openQuality')"
        >
          {{ qualityLabel }}
        </button>
      </span>
    </span>
    <span class="qp-capsule-meta">
      <span class="qp-capsule-artist">{{ statusText }}</span>
      <!-- The clock belongs with the track text: the seek bar stays a bare line so
           it can hug the bottom edge without a row of its own. -->
      <template v-if="hasTrack && total">
        <span class="qp-capsule-sep" aria-hidden="true">·</span>
        <span class="qp-capsule-clock">{{ elapsed }} / {{ total }}</span>
      </template>
    </span>
  </span>
</template>
