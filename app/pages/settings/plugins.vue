<script setup lang="ts">
import type { InstalledPlugin, PluginId, PluginMutationResult } from '@quickplay/plugins'

definePageMeta({ layout: 'settings' })

const { t } = useI18n()
const plugins = ref<InstalledPlugin[]>([])
const busy = ref(false)
const ready = ref(false)
const error = ref('')
const removal = ref<PluginId | null>(null)
const openingWindow = ref<PluginId | null>(null)

onMounted(async () => {
  const api = window.quickplay?.plugins
  if (!api)
    return
  try {
    plugins.value = await api.list()
    ready.value = true
  }
  catch {
    error.value = t('settings.plugins.errors.storage')
  }
})

async function mutate(action: () => Promise<PluginMutationResult>): Promise<void> {
  if (busy.value)
    return
  busy.value = true
  error.value = ''
  try {
    const result = await action()
    if (result.status === 'ok') {
      plugins.value = result.plugins
      removal.value = null
    }
    else if (result.status !== 'cancelled') {
      error.value = t(`settings.plugins.errors.${result.status}`)
    }
  }
  catch {
    error.value = t('settings.plugins.errors.storage')
  }
  finally {
    busy.value = false
  }
}

function install(): void {
  const api = window.quickplay?.plugins
  if (api)
    void mutate(() => api.install())
}

function toggle(plugin: InstalledPlugin): void {
  const api = window.quickplay?.plugins
  if (api)
    void mutate(() => api.setEnabled(plugin.id, !plugin.enabled))
}

async function openWindow(id: PluginId): Promise<void> {
  const api = window.quickplay?.pluginSurfaces
  if (!api || openingWindow.value)
    return
  openingWindow.value = id
  error.value = ''
  try {
    if (!await api.openPluginWindow(id, 'settings.plugins'))
      error.value = t('settings.plugins.panelError')
  }
  catch {
    error.value = t('settings.plugins.panelError')
  }
  finally {
    openingWindow.value = null
  }
}

function remove(id: PluginId): void {
  const api = window.quickplay?.plugins
  if (api)
    void mutate(() => api.remove(id))
}
</script>

<template>
  <SettingsPanel :title="t('settings.plugins.title')">
    <SettingsSection>
      <div class="space-y-4 p-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <p class="text-sm text-muted">{{ t('settings.plugins.installHint') }}</p>
          <UButton color="neutral" variant="outline" :disabled="!ready || busy" @click="install">
            {{ t('settings.plugins.install') }}
          </UButton>
        </div>
        <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>
        <p v-if="ready && !plugins.length" class="text-sm text-muted">{{ t('settings.plugins.empty') }}</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="plugin in plugins" :key="plugin.id" class="space-y-2 py-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="break-all font-medium">{{ plugin.name }} <span class="text-xs text-muted">{{ plugin.version }}</span></p>
                <p class="break-all text-xs text-muted">{{ plugin.id }}<template v-if="plugin.origin"> · {{ plugin.origin }}</template></p>
              </div>
              <div class="flex items-center gap-2">
                <UButton
                  color="neutral"
                  variant="outline"
                  :aria-pressed="plugin.enabled"
                  :aria-label="t('settings.plugins.enabledLabel', { name: plugin.name })"
                  :disabled="busy"
                  @click="toggle(plugin)"
                >
                  {{ t(plugin.enabled ? 'settings.plugins.enabled' : 'settings.plugins.disabled') }}
                </UButton>
                <UButton
                  v-if="plugin.enabled && plugin.extension?.permissions.includes('window.open')"
                  color="neutral"
                  variant="outline"
                  :loading="openingWindow === plugin.id"
                  @click="openWindow(plugin.id)"
                >
                  {{ t('settings.plugins.openWindow') }}
                </UButton>
                <UButton color="neutral" variant="ghost" :disabled="busy" @click="removal = plugin.id">
                  {{ t('settings.plugins.remove') }}
                </UButton>
              </div>
            </div>
            <template v-if="plugin.extension">
              <p v-if="plugin.extension.surfaces.length" class="text-sm text-muted">
                {{ t('settings.plugins.panelLocations', {
                  pages: plugin.extension.surfaces.map(surface => t(`settings.plugins.surfaces.${surface}`)).join(' · '),
                }) }}
              </p>
              <p v-if="plugin.extension.network" class="text-sm text-muted">
                {{ t('settings.plugins.publicNetwork') }}
              </p>
              <p v-if="plugin.extension.permissions.length" class="text-sm text-muted">
                {{ t('settings.plugins.panelPermissions', {
                  permissions: plugin.extension.permissions.map(permission => t(`settings.plugins.permissions.${permission}`)).join(' · '),
                }) }}
              </p>
            </template>
            <p v-else class="text-sm text-muted">
              {{ t(plugin.lyrics ? 'settings.plugins.musicWithLyrics' : 'settings.plugins.music') }}
            </p>
            <div v-if="removal === plugin.id" class="flex flex-wrap items-center gap-2">
              <p class="text-sm">{{ t('settings.plugins.confirmRemove', { name: plugin.name }) }}</p>
              <UButton color="error" variant="soft" :disabled="busy" @click="remove(plugin.id)">
                {{ t('settings.plugins.remove') }}
              </UButton>
              <UButton color="neutral" variant="ghost" :disabled="busy" @click="removal = null">
                {{ t('settings.plugins.cancel') }}
              </UButton>
            </div>
          </li>
        </ul>
      </div>
    </SettingsSection>
    <PluginExtensionSurface surface="settings.plugins" :plugins="plugins" />
  </SettingsPanel>
</template>
