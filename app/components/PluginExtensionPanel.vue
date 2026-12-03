<script setup lang="ts">
import type { ExtensionSurface, ExtensionView, InstalledPlugin } from '@quickplay/plugins'

const props = defineProps<{ plugin: InstalledPlugin, surface: ExtensionSurface }>()
const { t } = useI18n()
const view = shallowRef<ExtensionView | null>(null)
const busy = ref(false)
const failed = ref(false)

function close(): void {
  view.value = null
  failed.value = false
}

async function update(action?: string): Promise<void> {
  const api = window.quickplay?.pluginSurfaces
  if (!api || busy.value)
    return
  busy.value = true
  failed.value = false
  try {
    const next = action === undefined
      ? await api.openExtension(props.plugin.id, props.surface)
      : await api.runExtensionAction(props.plugin.id, props.surface, action)
    if (next)
      view.value = next
    else
      failed.value = true
  }
  catch {
    failed.value = true
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <article class="space-y-3 rounded-lg border border-default p-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="break-all font-medium">{{ plugin.name }}</h3>
      <UButton v-if="!view" size="sm" color="neutral" variant="outline" :loading="busy" @click="update()">
        {{ t('settings.plugins.openPanel') }}
      </UButton>
      <UButton v-else size="sm" color="neutral" variant="ghost" :disabled="busy" @click="close">
        {{ t('settings.plugins.closePanel') }}
      </UButton>
    </div>
    <template v-if="view">
      <div v-for="(block, index) in view.blocks" :key="block.type === 'button' ? block.action : index">
        <p v-if="block.type === 'text'" class="break-words text-sm text-muted">{{ block.text }}</p>
        <UButton v-else color="neutral" variant="outline" :disabled="busy" @click="update(block.action)">
          {{ block.label }}
        </UButton>
      </div>
    </template>
    <p v-if="failed" role="alert" class="text-sm text-error">{{ t('settings.plugins.panelError') }}</p>
  </article>
</template>
