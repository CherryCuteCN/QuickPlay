<script setup lang="ts">
import type { ExtensionSurface, InstalledPlugin } from '@quickplay/plugins'

const props = defineProps<{ surface: ExtensionSurface, plugins?: InstalledPlugin[] }>()
const { t } = useI18n()
const installed = shallowRef<InstalledPlugin[]>([])

onMounted(async () => {
  if (props.plugins !== undefined)
    return
  installed.value = await window.quickplay?.plugins?.list().catch(() => []) ?? []
})

const panels = computed(() => (props.plugins ?? installed.value)
  .filter(plugin => plugin.enabled && plugin.extension?.surfaces.includes(props.surface)))
</script>

<template>
  <SettingsSection v-if="panels.length">
    <div class="space-y-3 p-5">
      <h2 class="text-sm font-medium">{{ t('settings.plugins.panels') }}</h2>
      <template v-for="plugin in panels" :key="plugin.id">
        <PluginFrameworkPanel v-if="plugin.extension?.runtime === 'frame'" :plugin="plugin" :surface="surface" />
        <PluginExtensionPanel v-else :plugin="plugin" :surface="surface" />
      </template>
    </div>
  </SettingsSection>
</template>
