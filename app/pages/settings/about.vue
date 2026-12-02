<script setup lang="ts">
definePageMeta({ layout: 'settings' })

const { t } = useI18n()

const repository = 'https://github.com/CherryCuteCN/QuickPlay'
const links = [
  { id: 'source', icon: 'i-lucide-github', to: repository },
  { id: 'releases', icon: 'i-lucide-tag', to: `${repository}/releases` },
  { id: 'issues', icon: 'i-lucide-message-square', to: `${repository}/issues` },
] as const

const copyrightYear = ref<number>()
const rows = ref<{ label: string, value: string }[]>([])

onMounted(() => {
  copyrightYear.value = new Date().getFullYear()

  const versions = window.quickplay?.versions
  if (!versions)
    return

  rows.value = [
    { label: 'Electron', value: versions.electron },
    { label: 'Chromium', value: versions.chrome },
    { label: 'Node.js', value: versions.node },
  ]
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

      <SettingsSection>
        <h2 class="px-5 pt-5 pb-2 text-base font-semibold text-highlighted">
          GitHub
        </h2>
        <ul class="px-2 pb-2">
          <li v-for="link in links" :key="link.id">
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
              <UIcon name="i-lucide-external-link" class="size-4 shrink-0 text-muted" aria-hidden="true" />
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
            <UIcon name="i-lucide-external-link" class="size-3.5" aria-hidden="true" />
          </a>
        </div>
      </SettingsSection>

      <SettingsSection>
        <div class="space-y-2 px-5 py-5 text-sm leading-relaxed text-muted">
          <h2 class="text-base font-semibold text-highlighted">
            {{ t('settings.about.disclaimer.title') }}
          </h2>
          <p>{{ t('settings.about.disclaimer.service') }}</p>
          <p>{{ t('settings.about.disclaimer.use') }}</p>
          <p>{{ t('settings.about.disclaimer.warranty') }}</p>
        </div>
      </SettingsSection>

      <SettingsSection v-if="rows.length">
        <h2 class="px-5 pt-5 text-base font-semibold text-highlighted">
          {{ t('settings.about.runtime') }}
        </h2>
        <dl>
          <div
            v-for="row in rows"
            :key="row.label"
            class="flex items-center justify-between gap-8 border-b border-default px-5 py-3 last:border-b-0"
          >
            <dt class="text-sm text-muted">{{ row.label }}</dt>
            <dd class="text-sm tabular-nums text-highlighted">{{ row.value || '—' }}</dd>
          </div>
        </dl>
      </SettingsSection>
    </div>
  </SettingsPanel>
</template>
