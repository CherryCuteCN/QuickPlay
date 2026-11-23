<script setup lang="ts">
definePageMeta({ layout: 'settings' })

const { t } = useI18n()

const rows = ref<{ label: string, value: string }[]>([])

onMounted(() => {
  const versions = window.quickplay?.versions
  if (!versions)
    return

  rows.value = [
    { label: 'Electron', value: versions.electron },
    { label: 'Chrome', value: versions.chrome },
    { label: 'Node', value: versions.node },
  ]
})
</script>

<template>
  <SettingsPanel :title="t('settings.about.title')">
    <SettingsSection v-if="rows.length">
      <div
        v-for="row in rows"
        :key="row.label"
        class="flex items-center justify-between gap-8 border-b border-default px-5 py-4 last:border-b-0"
      >
        <span class="text-[15px] text-muted">{{ row.label }}</span>
        <span class="text-[15px] tabular-nums text-highlighted">{{ row.value || '—' }}</span>
      </div>
    </SettingsSection>
  </SettingsPanel>
</template>
