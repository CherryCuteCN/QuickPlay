<script setup lang="ts">
import type { UpdateState } from '@quickplay/updater'
import { aboutExternalLinkIcon, aboutLinks, repository } from '~/utils/about-links'

definePageMeta({ layout: 'settings' })

const { t } = useI18n()

const copyrightYear = ref<number>()
const update = shallowRef<UpdateState>()
const updateBridge = shallowRef<Window['quickplay']['updater']>()
const bridgeError = ref(false)
const updateBusy = computed(() => ['checking', 'downloading', 'installing'].includes(update.value?.phase ?? ''))
const canInstall = computed(() => update.value?.phase === 'ready' || update.value?.phase === 'installFailed')
let stopListening: (() => void) | undefined
let updateTimer: ReturnType<typeof setInterval> | undefined

async function runUpdateAction(action: () => Promise<void>) {
  bridgeError.value = false
  try {
    await action()
  }
  catch {
    bridgeError.value = true
  }
}

function setUpdateMirror(enabled: boolean) {
  const bridge = updateBridge.value
  if (bridge)
    void runUpdateAction(() => bridge.setMirror(enabled))
}

onMounted(() => {
  copyrightYear.value = new Date().getFullYear()
  const bridge = window.quickplay?.updater
  if (!bridge)
    return

  updateBridge.value = bridge
  stopListening = bridge.onState(state => { update.value = state })
  void runUpdateAction(async () => {
    const state = await bridge.read()
    update.value ??= state
    await bridge.check()
  })
  updateTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && !updateBusy.value && !canInstall.value)
      void runUpdateAction(bridge.check)
  }, 5 * 60 * 1000)
})

onBeforeUnmount(() => {
  stopListening?.()
  clearInterval(updateTimer)
})
</script>

<template>
  <SettingsPanel :title="t('settings.about.title')">
    <div class="space-y-4">
      <SettingsSection>
        <div class="flex items-center gap-4 px-5 pt-5">
          <img src="/apple-touch-icon.png" alt="" width="60" height="60" class="size-15 shrink-0">
          <h2 class="text-2xl font-semibold text-highlighted">
            QuickPlay
          </h2>
        </div>
        <div class="space-y-2 px-5 pt-3 pb-5 text-sm leading-relaxed text-muted">
          <p>{{ t('settings.about.intro') }}</p>
          <p>{{ t('settings.about.provider') }}</p>
        </div>
      </SettingsSection>

      <SettingsSection v-if="updateBridge">
        <div class="space-y-4 border-b border-default px-5 py-5">
          <h2 class="text-base font-semibold text-highlighted">
            {{ t('settings.about.updates.title') }}
          </h2>
          <dl class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt class="text-muted">{{ t('settings.about.updates.currentVersion') }}</dt>
            <dd class="font-medium text-highlighted">{{ update?.currentVersion ?? '—' }}</dd>
            <dt class="text-muted">{{ t('settings.about.updates.latestVersion') }}</dt>
            <dd class="font-medium text-highlighted">{{ update?.latestVersion ?? '—' }}</dd>
          </dl>
          <div class="flex flex-wrap items-center gap-3">
            <UButton
              v-if="canInstall"
              :label="t('settings.about.updates.install')"
              @click="runUpdateAction(updateBridge.install)"
            />
            <UButton
              v-else
              :label="t('settings.about.updates.check')"
              color="neutral"
              variant="soft"
              :disabled="updateBusy"
              @click="runUpdateAction(updateBridge.check)"
            />
            <UButton
              v-if="update?.phase === 'manual' || update?.phase === 'manualSignature' || update?.phase === 'checkFailed' || update?.phase === 'downloadFailed' || update?.phase === 'installFailed'"
              :label="t('settings.about.updates.openReleases')"
              :to="`${repository}/releases/latest`"
              target="_blank"
              rel="noopener noreferrer"
              color="neutral"
              variant="ghost"
            />
          </div>
          <p class="text-sm text-muted" role="status">
            {{ t(`settings.about.updates.status.${bridgeError ? 'checkFailed' : (update?.phase ?? 'idle')}`) }}
            <template v-if="update?.phase === 'downloading' && update.progress !== null">
              {{ update.progress }}%
            </template>
            <template v-if="update?.mirrorFallback">
              {{ t('settings.about.updates.mirrorFallback') }}
            </template>
          </p>
        </div>
        <SettingsSwitch
          :model-value="update?.mirrorEnabled ?? false"
          :disabled="!update?.mirrorAvailable || update.phase === 'downloading' || update.phase === 'installing'"
          :label="t('settings.about.updates.mirror')"
          aria-describedby="update-mirror-description"
          @update:model-value="setUpdateMirror"
        >
          <span id="update-mirror-description" class="text-sm text-muted">
            {{ t(update?.mirrorAvailable ? 'settings.about.updates.mirrorDescription' : 'settings.about.updates.mirrorUnavailable') }}
          </span>
        </SettingsSwitch>
      </SettingsSection>

      <SettingsSection>
        <h2 class="px-5 pt-5 pb-2 text-base font-semibold text-highlighted">
          GitHub
        </h2>
        <ul class="px-2 pb-2">
          <li v-for="link in aboutLinks" :key="link.id">
            <a
              :href="link.to"
              target="_blank"
              rel="noopener noreferrer"
              class="flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
            >
              <UIcon :name="link.icon" class="size-4 shrink-0 text-muted" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium text-highlighted">
                  {{ t(`settings.about.links.${link.id}.title`) }}
                </span>
                <span class="block text-sm text-muted">
                  {{ t(`settings.about.links.${link.id}.description`) }}
                </span>
              </span>
              <UIcon :name="aboutExternalLinkIcon" class="size-4 shrink-0 text-muted" aria-hidden="true" />
            </a>
          </li>
        </ul>
      </SettingsSection>

      <SettingsSection>
        <div class="space-y-2 px-5 py-5 text-sm leading-relaxed text-muted">
          <h2 class="text-base font-semibold text-highlighted">
            {{ t('settings.about.license.title') }}
          </h2>
          <p v-if="copyrightYear">© {{ copyrightYear }} Cherry Fu</p>
          <p>{{ t('settings.about.license.software') }}</p>
          <p>{{ t('settings.about.license.content') }}</p>
          <a
            :href="`${repository}/blob/HEAD/LICENSE`"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1.5 rounded text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary"
          >
            {{ t('settings.about.license.link') }}
            <UIcon :name="aboutExternalLinkIcon" class="size-3.5" aria-hidden="true" />
          </a>
        </div>
      </SettingsSection>

      <SettingsSection>
        <div class="space-y-2 px-5 py-5 text-sm leading-relaxed text-muted">
          <h2 class="text-base font-semibold text-highlighted">
            {{ t('settings.about.disclaimer.title') }}
          </h2>
          <p>{{ t('settings.about.disclaimer.text') }}</p>
        </div>
      </SettingsSection>
    </div>
  </SettingsPanel>
</template>
