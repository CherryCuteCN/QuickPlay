<script setup lang="ts">
/**
 * The capsule's quality sheet.
 *
 * Every platform tier is listed, including the ones this account cannot stream: a
 * locked row with its plan beside it explains the limit, while a hidden row just
 * looks like the platform is broken.
 *
 * "Follow the platform" is a row of its own rather than a reset button: it is what
 * makes a song without a master play at its own ceiling instead of reporting a
 * downgrade the listener cannot act on.
 */

import type { QualityOffer } from '@quickplay/providers'
import { lockedReasonKey, offersPlan, tierDetail } from '~/utils/quality'

const props = defineProps<{
  entries: QualityOffer[]
  /** The request in force: `auto` or a fixed rung, for the "following" check. */
  following: boolean
  /** The platform tier id currently streaming, when known. */
  deliveredTierId: string | null
  /** Delivered rung, used when the platform reported no tier id. */
  deliveredQuality: QualityOffer['quality'] | undefined
  /** Plan the signed-in account holds; a locked row names what it needs. */
  held: 'free' | 'vip' | 'svip'
  /** The note under the list, or null when the stream arrived as asked. */
  shortfall: string | null
}>()

const emit = defineEmits<{
  pick: [entry: QualityOffer]
  follow: []
  close: []
}>()

const { t } = useI18n()

/** Why a row is locked, or null when it is playable. */
function lockText(entry: QualityOffer): string | null {
  const key = lockedReasonKey(entry, props.held)
  return key ? t(key) : null
}

/** The plan a locked row costs, or null when no subscription would help. */
function planText(entry: QualityOffer): string | null {
  return offersPlan(entry) ? t(`player.quality.plans.${entry.membership}`) : null
}

/**
 * Whether a row is the stream that is playing right now.
 *
 * Compares the platform tier id, not the shared rung: QQ ships several masters on
 * one rung (SQ and Hi-Res both read as lossless-ish), and matching by rung would
 * light up two rows at once.
 */
function isCurrent(entry: QualityOffer): boolean {
  if (props.deliveredTierId)
    return entry.id === props.deliveredTierId
  return entry.quality === props.deliveredQuality
}
</script>

<template>
  <div
    class="qp-capsule-sheet"
    role="dialog"
    :aria-label="t('player.quality.title')"
    @click.self="emit('close')"
  >
    <div class="qp-capsule-sheet-head">
      <span class="qp-capsule-sheet-title">{{ t('player.quality.title') }}</span>
      <button
        type="button"
        class="qp-capsule-sheet-close"
        :aria-label="t('player.quality.close')"
        @click="emit('close')"
      >
        <UIcon name="i-lucide-x" class="qp-capsule-icon" />
      </button>
    </div>

    <button
      type="button"
      class="qp-capsule-tier qp-capsule-auto"
      :class="following ? 'is-current' : ''"
      role="option"
      :aria-selected="following"
      @click="emit('follow')"
    >
      <span class="qp-capsule-tier-copy">
        <span class="qp-capsule-tier-name">{{ t('player.quality.auto') }}</span>
        <span class="qp-capsule-tier-detail">{{ t('player.quality.autoHint') }}</span>
      </span>
      <UIcon
        v-if="following"
        name="i-lucide-check"
        class="qp-capsule-tier-check"
        aria-hidden="true"
      />
    </button>

    <ul v-if="entries.length > 0" class="qp-capsule-tiers" role="listbox">
      <li v-for="entry in entries" :key="entry.id" role="presentation">
        <button
          type="button"
          role="option"
          class="qp-capsule-tier"
          :class="[entry.reachable ? '' : 'is-locked', isCurrent(entry) ? 'is-current' : '']"
          :aria-selected="isCurrent(entry)"
          :aria-disabled="entry.reachable ? undefined : 'true'"
          @click="emit('pick', entry)"
        >
          <span class="qp-capsule-tier-copy">
            <span class="qp-capsule-tier-name">{{ entry.label }}</span>
            <span class="qp-capsule-tier-detail">
              {{ tierDetail(entry) }}
              <template v-if="lockText(entry)">
                · {{ lockText(entry) }}
              </template>
            </span>
          </span>
          <span
            v-if="planText(entry)"
            class="qp-capsule-tier-plan"
            :data-plan="entry.membership"
          >
            <UIcon
              :name="entry.reachable ? 'i-lucide-crown' : 'i-lucide-lock'"
              class="qp-capsule-tier-plan-icon"
              aria-hidden="true"
            />
            {{ planText(entry) }}
          </span>
          <UIcon
            v-else-if="isCurrent(entry)"
            name="i-lucide-check"
            class="qp-capsule-tier-check"
            aria-hidden="true"
          />
        </button>
      </li>
    </ul>
    <p v-else class="qp-capsule-sheet-note">
      {{ t('player.quality.empty') }}
    </p>

    <p v-if="shortfall" class="qp-capsule-sheet-note">
      {{ shortfall }}
    </p>
  </div>
</template>
