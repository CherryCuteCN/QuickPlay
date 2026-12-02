<script setup lang="ts">
import {
  audioQualities,
  DEFAULT_QUALITY_REQUEST,
  meetsMembership,
  providerQualityTiers,
  providers,
  type Membership,
  type QualityRequest,
  type QualityTier,
} from '@quickplay/providers'
import { membershipWeight } from '~/utils/membership'
import { qualityPreference } from '~/utils/quality-preference'

definePageMeta({ layout: 'settings' })

const { t, te } = useI18n()
const preference = qualityPreference()
const requests: QualityRequest[] = ['auto', ...[...audioQualities].reverse()]

const savedQuality = ref<QualityRequest>(DEFAULT_QUALITY_REQUEST)
const selectedQuality = computed({
  get: () => savedQuality.value,
  set: (request: QualityRequest) => {
    savedQuality.value = request
    preference.set(request)
  },
})

const platforms = providers.filter(({ id }) => providerQualityTiers[id]?.length)
const selectedProvider = ref(platforms[0]?.id ?? '')
const tiers = computed(() => [...(providerQualityTiers[selectedProvider.value] ?? [])]
  .sort((left, right) =>
    audioQualities.indexOf(right.quality) - audioQualities.indexOf(left.quality)
    || membershipWeight(left.membership) - membershipWeight(right.membership),
  )
  .map(tier => ({ ...tier, spec: tierSpec(tier), locked: needsPlan(tier) })))

interface PlanStatus {
  signedIn: boolean
  membership: Membership
}

interface PlanStatusBridge {
  cachedStatus: () => Promise<PlanStatus | null>
  refreshStatus: () => Promise<PlanStatus>
}

const ready = ref(false)
const account = shallowRef<PlanStatus | null>(null)

onMounted(() => {
  savedQuality.value = preference.get()
  ready.value = true
})

watch([ready, selectedProvider], async ([mounted, provider], _, onCleanup) => {
  account.value = null
  if (!mounted || !provider)
    return

  const bridges: Partial<Record<string, PlanStatusBridge>> = window.quickplay?.providers ?? {}
  const bridge = bridges[provider]
  if (!bridge)
    return

  let active = true
  onCleanup(() => { active = false })

  const cached = await bridge.cachedStatus().catch(() => null)
  if (!active)
    return
  account.value = cached

  const fresh = await bridge.refreshStatus().catch(() => null)
  if (active && fresh)
    account.value = fresh
})

function platformName(platform: (typeof platforms)[number]): string {
  const key = `library.providers.${platform.id}`
  return te(key) ? t(key) : platform.name
}

function planName(membership: Membership): string {
  return selectedProvider.value === 'qqmusic'
    ? t(`settings.quality.plans.${membership}`)
    : t(`settings.quality.platformPlans.${membership}`)
}

function needsPlan(tier: QualityTier): boolean {
  return account.value !== null && !meetsMembership(
    account.value.signedIn ? account.value.membership : 'free',
    tier.membership,
  )
}

function tierSpec(tier: QualityTier): string {
  const container = tier.format?.toUpperCase()
  const depth = tier.bitDepth && `${tier.bitDepth} bit`
  const rate = tier.sampleRateHz && `${tier.sampleRateHz / 1000} kHz`
  const bitrate = tier.bitrateKbps && `${tier.bitrateKbps} kbps`
  return [container, depth, rate, bitrate].filter(Boolean).join(' · ')
}
</script>

<template>
  <SettingsPanel :title="t('settings.quality.title')">
    <div class="qp-quality-settings">
      <SettingsSection>
        <div class="qp-quality-header">
          <div class="qp-quality-copy">
            <label for="preferred-quality" class="qp-quality-title">{{ t('settings.quality.group') }}</label>
            <p id="quality-description" class="qp-quality-detail">
              {{ t(`settings.quality.rungs.${selectedQuality}`) }}
            </p>
          </div>

          <div class="qp-quality-control">
            <select
              id="preferred-quality"
              v-model="selectedQuality"
              aria-describedby="quality-description"
            >
              <option v-for="request in requests" :key="request" :value="request">
                {{ t(`settings.quality.levels.${request}`) }}
              </option>
            </select>
            <UIcon name="i-lucide-chevron-down" class="qp-quality-caret" aria-hidden="true" />
          </div>
        </div>
        <p class="qp-quality-hint">{{ t('settings.quality.hint') }}</p>
      </SettingsSection>

      <SettingsSection v-if="platforms.length" aria-labelledby="quality-tiers">
        <div class="qp-quality-header">
          <div class="qp-quality-copy">
            <h2 id="quality-tiers" class="qp-quality-title">{{ t('settings.quality.tiers') }}</h2>
            <p v-if="account" class="qp-quality-detail">
              {{ account.signedIn
                ? t('settings.quality.accountPlan', { plan: planName(account.membership) })
                : t('settings.quality.accountFree') }}
            </p>
          </div>

          <div v-if="platforms.length > 1" class="qp-quality-control">
            <select v-model="selectedProvider" :aria-label="t('settings.nav.providers')">
              <option v-for="platform in platforms" :key="platform.id" :value="platform.id">
                {{ platformName(platform) }}
              </option>
            </select>
            <UIcon name="i-lucide-chevron-down" class="qp-quality-caret" aria-hidden="true" />
          </div>
          <span v-else-if="platforms[0]" class="qp-quality-platform">{{ platformName(platforms[0]) }}</span>
        </div>

        <ul class="qp-quality-tiers">
          <li v-for="tier in tiers" :key="tier.id" class="qp-tier">
            <div class="qp-quality-copy">
              <span class="qp-tier-name">{{ tier.label }}</span>
              <span v-if="tier.spec" class="qp-quality-detail">{{ tier.spec }}</span>
            </div>
            <span
              v-if="tier.membership !== 'free'"
              class="qp-tier-plan"
              :data-plan="tier.membership"
            >
              <UIcon
                :name="tier.locked ? 'i-lucide-lock' : 'i-lucide-crown'"
                class="size-3 shrink-0"
                aria-hidden="true"
              />
              {{ tier.locked ? t('settings.quality.requiresPlan', { plan: planName(tier.membership) }) : planName(tier.membership) }}
            </span>
          </li>
        </ul>
      </SettingsSection>
    </div>
  </SettingsPanel>
</template>

<style scoped>
.qp-quality-settings {
  display: grid;
  gap: 16px;
}

.qp-quality-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 20px;
  padding: 16px 20px;
}

.qp-quality-copy {
  display: grid;
  min-width: 0;
  gap: 2px;
  overflow-wrap: anywhere;
}

.qp-quality-title {
  margin: 0;
  color: var(--ui-text-highlighted);
  font-size: 15px;
  font-weight: 600;
}

.qp-quality-detail,
.qp-quality-hint {
  margin: 0;
  color: var(--ui-text-muted);
  font-size: 12px;
  line-height: 1.5;
}

.qp-quality-hint {
  padding: 0 20px 16px;
}

.qp-quality-control {
  position: relative;
  min-width: min(100%, 144px);
  max-width: 100%;
}

.qp-quality-control select {
  width: 100%;
  min-height: 36px;
  appearance: none;
  padding: 6px 32px 6px 11px;
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  background: var(--ui-bg-elevated);
  color: var(--ui-text-highlighted);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.qp-quality-control select:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}

.qp-quality-caret {
  position: absolute;
  top: 50%;
  right: 10px;
  width: 14px;
  height: 14px;
  transform: translateY(-50%);
  color: var(--ui-text-muted);
  pointer-events: none;
}

.qp-quality-platform {
  color: var(--ui-text-highlighted);
  font-size: 13px;
  font-weight: 600;
}

.qp-quality-tiers {
  margin: 0;
  padding: 0;
  list-style: none;
}

.qp-tier {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 10px 20px;
  border-top: 1px solid var(--ui-border);
}

.qp-tier-name {
  color: var(--ui-text-highlighted);
  font-size: 13px;
  font-weight: 600;
}

.qp-tier .qp-quality-detail {
  font-variant-numeric: tabular-nums;
}

.qp-tier-plan {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
}

.qp-tier-plan[data-plan='vip'] {
  background: rgb(176 122 32 / 16%);
  color: rgb(140 90 12);
}

.qp-tier-plan[data-plan='svip'] {
  background: rgb(120 80 200 / 16%);
  color: rgb(94 56 168);
}

.dark .qp-tier-plan[data-plan='vip'] {
  background: rgb(244 196 108 / 16%);
  color: rgb(244 208 140);
}

.dark .qp-tier-plan[data-plan='svip'] {
  background: rgb(186 156 255 / 18%);
  color: rgb(198 176 255);
}
</style>
