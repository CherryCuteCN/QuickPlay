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

import { isProviderId } from '@quickplay/providers/registry'
import type { Membership, QualityOffer, QualityRequest } from '@quickplay/providers'
import { findQualityTier, lockedReasonKey, offersPlan, tierDetail } from '~/utils/quality'

const props = defineProps<{
  entries: QualityOffer[]
  provider: string
  request: QualityRequest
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
const planName = (membership: Membership) => t(isProviderId(props.provider)
  ? `musicProviders.${props.provider}.plans.${membership}`
  : `settings.quality.platformPlans.${membership}`)

const currentTier = computed(() => findQualityTier(props.entries, props.deliveredQuality, props.deliveredTierId))

const selected = computed(() => {
  if (props.request === 'auto')
    return 'auto'
  const tier = currentTier.value?.quality === props.request
    ? currentTier.value
    : findQualityTier(props.entries, props.request)
  return tier ? `tier:${tier.id}` : ''
})

const items = computed(() => [
  {
    value: 'auto',
    label: t('player.quality.auto'),
    description: t('player.quality.autoHint'),
    class: 'qp-capsule-auto',
    entry: undefined,
    onSelect: (event: Event) => {
      event.preventDefault()
      emit('follow')
    },
  },
  ...props.entries.map((entry) => {
    const lock = lockedReasonKey(entry, props.held)
    const planLock = lock === 'player.quality.locked.vip' || lock === 'player.quality.locked.svip'
    const lockLabel = planLock
      ? t('settings.quality.requiresPlan', { plan: planName(entry.membership) })
      : lock && t(lock)
    return {
      value: `tier:${entry.id}`,
      label: entry.label,
      description: [tierDetail(entry), lockLabel].filter(Boolean).join(' · '),
      disabled: !entry.reachable,
      entry,
      onSelect: (event: Event) => {
        event.preventDefault()
        emit('pick', entry)
      },
    }
  }),
])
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

    <UListbox
      :items="items"
      :model-value="selected"
      :aria-label="t('player.quality.title')"
      value-key="value"
      highlight-on-hover
      size="xs"
      :ui="{
        root: 'flex-1 rounded-none ring-0',
        content: 'qp-capsule-tiers max-h-none',
        group: 'p-0',
        item: 'qp-capsule-tier items-center',
        itemLabel: 'qp-capsule-tier-name',
        itemDescription: 'qp-capsule-tier-detail',
        itemTrailingIcon: 'qp-capsule-tier-check size-3',
      }"
    >
      <template #item-trailing="{ item }">
        <span v-if="item.entry && item.entry.id === currentTier?.id" class="qp-capsule-tier-current">
          {{ t('player.quality.current') }}
        </span>
        <span
          v-if="item.entry && offersPlan(item.entry, held)"
          class="qp-capsule-tier-plan"
          :data-plan="item.entry.membership"
        >
          <UIcon
            :name="item.entry.reachable ? 'i-lucide-crown' : 'i-lucide-lock'"
            class="qp-capsule-tier-plan-icon"
            aria-hidden="true"
          />
          {{ planName(item.entry.membership) }}
        </span>
      </template>
    </UListbox>

    <p v-if="entries.length === 0" class="qp-capsule-sheet-note">
      {{ t('player.quality.empty') }}
    </p>

    <p v-if="shortfall" class="qp-capsule-sheet-note">
      {{ shortfall }}
    </p>
  </div>
</template>
