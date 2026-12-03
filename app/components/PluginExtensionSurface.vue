<script setup lang="ts">
import type { ExtensionSurface, InstalledPlugin } from '@quickplay/plugins'

const props = defineProps<{ surface: ExtensionSurface, plugins?: InstalledPlugin[], compact?: boolean }>()
const { t } = useI18n()
const installed = shallowRef<InstalledPlugin[]>([])
const expanded = ref(false)
let generation = 0
let unsubscribe: (() => void) | undefined

async function refresh() {
  const api = window.quickplay?.pluginSurfaces
  if (!api || props.plugins !== undefined)
    return
  const current = ++generation
  const next = await api.listExtensions(props.surface).catch(() => [])
  if (current === generation)
    installed.value = next
}

onMounted(() => {
  unsubscribe = window.quickplay?.pluginSurfaces?.onExtensionsChanged(refresh)
  void refresh()
})
onBeforeUnmount(() => {
  generation += 1
  unsubscribe?.()
})

const panels = computed(() => (props.plugins ?? installed.value)
  .filter(plugin => plugin.enabled && plugin.extension?.surfaces.includes(props.surface)))
</script>

<template>
  <template v-if="panels.length">
    <details
      v-if="compact"
      class="shrink-0 border-y border-default bg-default px-4 py-2"
      @toggle="expanded = ($event.currentTarget as HTMLDetailsElement).open"
    >
      <summary class="cursor-pointer text-sm font-medium">{{ t('settings.plugins.panels') }}</summary>
      <div v-if="expanded" class="qp-scroll mt-2 max-h-60 space-y-2 overflow-y-auto overscroll-contain">
        <template v-for="plugin in panels" :key="plugin.id">
          <PluginFrameworkPanel v-if="plugin.extension?.runtime === 'frame'" :plugin="plugin" :surface="surface" compact />
          <PluginExtensionPanel v-else :plugin="plugin" :surface="surface" />
        </template>
      </div>
    </details>
    <SettingsSection v-else>
      <div class="space-y-3 p-5">
        <h2 class="text-sm font-medium">{{ t('settings.plugins.panels') }}</h2>
        <template v-for="plugin in panels" :key="plugin.id">
          <PluginFrameworkPanel v-if="plugin.extension?.runtime === 'frame'" :plugin="plugin" :surface="surface" />
          <PluginExtensionPanel v-else :plugin="plugin" :surface="surface" />
        </template>
      </div>
    </SettingsSection>
  </template>
</template>
