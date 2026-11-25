<script setup lang="ts">
import {
  audioQualities,
  DEFAULT_AUDIO_QUALITY,
  DEFAULT_MEMBERSHIP,
  providerQualityTiers,
  type AudioQuality,
  type Membership,
  type QualityTier,
} from '@quickplay/providers'
import { membershipWeight } from '~/utils/membership'
import { qualityPreference } from '~/utils/quality-preference'

definePageMeta({ layout: 'settings' })

const { t } = useI18n()

/**
 * The rungs, worst to best, as the picker offers them.
 *
 * The chosen level is a *preference*, not a promise: a platform still degrades
 * to what the plan allows, and the capsule reports what actually arrived. That
 * is why this page also lists each platform's tiers with the plan they cost —
 * so "为什么无损没生效" has an answer before the listener asks.
 */
const rungs = audioQualities

const preference = qualityPreference()

// The saved level lives in localStorage, which the prerendered HTML can never
// know. Render the default on the first pass — server and client agree — and
// swap in the real one after mount.
const ready = ref(false)
const selected = ref<AudioQuality>(DEFAULT_AUDIO_QUALITY)
const membership = ref<Membership>(DEFAULT_MEMBERSHIP)
const signedIn = ref(false)
const group = ref<HTMLElement | null>(null)

/** QQ's tiers, cheapest plan first inside a rung, for the "what each costs" list. */
const tiers = [...(providerQualityTiers.qqmusic ?? [])]
  .slice()
  .sort((left, right) => {
    if (left.quality !== right.quality)
      return audioQualities.indexOf(right.quality) - audioQualities.indexOf(left.quality)
    return membershipWeight(left.membership) - membershipWeight(right.membership)
  })

const canStream = (needed: Membership) => membershipWeight(membership.value) >= membershipWeight(needed)

/**
 * The spec line under a platform tier.
 *
 * For the paid masters the sample rate and bit depth are the whole point — two
 * FLAC rows differing only by plan look identical otherwise, and "为什么超级会员
 * 听起来一样" is exactly the confusion that creates.
 */
function tierSpec(tier: QualityTier): string {
  const container = tier.format?.toUpperCase() ?? ''
  const depth = tier.bitDepth ? `${tier.bitDepth}bit` : ''
  const rate = tier.sampleRateHz ? `${Math.round(tier.sampleRateHz / 100) / 10} kHz` : ''
  const bitrate = tier.bitrateKbps ? `${tier.bitrateKbps} kbps` : ''
  return [container, [depth, rate].filter(Boolean).join('/'), bitrate].filter(Boolean).join(' · ')
}

onMounted(async () => {
  // The client-side preference instance reads `localStorage` when it is first
  // created, so this is the saved level; the prerendered HTML can only ever know
  // the default, which is why the picker stays on it until now.
  selected.value = preference.get()
  ready.value = true
  const api = window.quickplay?.providers.qqmusic
  if (!api)
    return
  try {
    const status = await api.status()
    signedIn.value = status.signedIn
    membership.value = status.membership
  }
  catch {
    // A status lookup that fails only costs the plan hint, never the picker.
  }
})

function choose(quality: AudioQuality, focus = false) {
  selected.value = quality
  preference.set(quality)
  if (focus)
    group.value?.querySelector<HTMLElement>(`[data-quality="${quality}"]`)?.focus()
}

function onKey(event: KeyboardEvent) {
  const index = rungs.indexOf(selected.value)
  let next: AudioQuality | undefined
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    event.preventDefault()
    next = rungs[(index + 1) % rungs.length]
  }
  else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    event.preventDefault()
    next = rungs[(index - 1 + rungs.length) % rungs.length]
  }
  if (next)
    choose(next, true)
}
</script>

<template>
  <SettingsPanel :title="t('settings.quality.title')">
    <SettingsSection>
      <div class="qp-quality-account">
        <span class="qp-quality-account-copy">
          <span class="qp-quality-account-label">{{ t('settings.quality.account') }}</span>
          <span class="qp-quality-account-value">
            {{ signedIn ? t(`settings.quality.plans.${membership}`) : t('settings.quality.accountFree') }}
          </span>
        </span>
        <span v-if="membership !== 'free'" class="qp-quality-plan" :data-plan="membership">
          <UIcon name="i-lucide-crown" class="size-3.5" aria-hidden="true" />
          {{ t(`settings.quality.plans.${membership}`) }}
        </span>
      </div>
      <p class="qp-quality-hint">
        {{ signedIn ? t('settings.quality.hint') : t('settings.quality.accountHint') }}
      </p>
    </SettingsSection>

    <SettingsSection class="qp-quality-section">
      <div
        ref="group"
        role="radiogroup"
        :aria-label="t('settings.quality.group')"
        @keydown="onKey"
      >
        <button
          v-for="rung in rungs"
          :key="rung"
          type="button"
          role="radio"
          class="qp-quality-row"
          :data-quality="rung"
          :aria-checked="selected === rung"
          :tabindex="ready && selected === rung ? 0 : -1"
          @click="choose(rung)"
        >
          <span class="qp-quality-copy">
            <span class="qp-quality-name">{{ t(`settings.quality.levels.${rung}`) }}</span>
            <span class="qp-quality-detail">{{ t(`settings.quality.rungs.${rung}`) }}</span>
          </span>
          <UIcon
            v-if="ready && selected === rung"
            name="i-lucide-check"
            class="size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
        </button>
      </div>
    </SettingsSection>

    <SettingsSection class="qp-quality-section">
      <div class="qp-quality-head">
        <span class="qp-quality-head-title">{{ t('settings.quality.tiers') }}</span>
      </div>
      <ul class="qp-quality-tiers">
        <li
          v-for="tier in tiers"
          :key="tier.id"
          class="qp-tier"
          :class="canStream(tier.membership) ? '' : 'is-locked'"
        >
          <span class="qp-tier-copy">
            <span class="qp-tier-name">{{ tier.label }}</span>
            <span class="qp-tier-detail">
              {{ tierSpec(tier) }}
            </span>
          </span>
          <span v-if="tier.membership !== 'free'" class="qp-tier-plan" :data-plan="tier.membership">
            <UIcon
              :name="canStream(tier.membership) ? 'i-lucide-crown' : 'i-lucide-lock'"
              class="size-3"
              aria-hidden="true"
            />
            {{ t(`settings.quality.plans.${tier.membership}`) }}
          </span>
        </li>
      </ul>
    </SettingsSection>
  </SettingsPanel>
</template>

<style scoped>
.qp-quality-account {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 20px 10px;
}

.qp-quality-account-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.qp-quality-account-label {
  color: var(--ui-text-muted);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.qp-quality-account-value {
  color: var(--ui-text-highlighted);
  font-size: 15px;
  font-weight: 600;
}

.qp-quality-plan,
.qp-tier-plan {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  line-height: 20px;
  white-space: nowrap;
}

.qp-quality-plan[data-plan='vip'],
.qp-tier-plan[data-plan='vip'] {
  background: rgb(176 122 32 / 16%);
  color: rgb(140 90 12);
}

.qp-quality-plan[data-plan='svip'],
.qp-tier-plan[data-plan='svip'] {
  background: rgb(120 80 200 / 16%);
  color: rgb(94 56 168);
}

.dark .qp-quality-plan[data-plan='vip'],
.dark .qp-tier-plan[data-plan='vip'] {
  background: rgb(244 196 108 / 16%);
  color: rgb(244 208 140);
}

.dark .qp-quality-plan[data-plan='svip'],
.dark .qp-tier-plan[data-plan='svip'] {
  background: rgb(186 156 255 / 18%);
  color: rgb(198 176 255);
}

.qp-quality-hint {
  margin: 0;
  padding: 0 20px 16px;
  color: var(--ui-text-muted);
  font-size: 13px;
  line-height: 18px;
}

.qp-quality-section + .qp-quality-section {
  margin-top: 12px;
}

.qp-quality-row {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 32px;
  padding: 14px 20px;
  border: 0;
  border-bottom: 1px solid var(--ui-border);
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  text-align: start;
  cursor: pointer;
  user-select: none;
  transition:
    background-color 0.2s ease,
    color 0.2s ease;
}

.qp-quality-row:last-child {
  border-bottom: 0;
}

.qp-quality-row:hover {
  background: var(--ui-bg-elevated);
}

.qp-quality-row[aria-checked='true'] {
  color: var(--ui-text-highlighted);
}

.qp-quality-row:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: -2px;
}

.qp-quality-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.qp-quality-name {
  font-size: 15px;
  font-weight: 600;
}

.qp-quality-detail {
  color: var(--ui-text-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.qp-quality-head {
  padding: 12px 20px 6px;
}

.qp-quality-head-title {
  color: var(--ui-text-muted);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.qp-quality-tiers {
  margin: 0;
  padding: 0;
  list-style: none;
}

.qp-tier {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 20px;
  border-top: 1px solid var(--ui-border);
}

.qp-tier.is-locked .qp-tier-name,
.qp-tier.is-locked .qp-tier-detail {
  opacity: 0.55;
}

.qp-tier-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.qp-tier-name {
  color: var(--ui-text-highlighted);
  font-size: 14px;
  font-weight: 600;
}

.qp-tier-detail {
  color: var(--ui-text-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
</style>
