<script setup lang="ts">
definePageMeta({ layout: 'settings' })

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
  <SettingsPanel title="关于">
    <div>
      <h2 class="text-lg font-semibold tracking-tight text-highlighted">
        QuickPlay
      </h2>
      <p class="mt-1 text-sm text-muted">
        桌面播放器。
      </p>
    </div>
    <dl v-if="rows.length" class="qp-glass-surface overflow-hidden rounded-2xl border">
      <div
        v-for="row in rows"
        :key="row.label"
        class="flex items-center justify-between gap-4 border-b border-default px-5 py-4 text-base last:border-b-0"
      >
        <dt class="text-muted">
          {{ row.label }}
        </dt>
        <dd class="font-medium text-highlighted">
          {{ row.value || '—' }}
        </dd>
      </div>
    </dl>
  </SettingsPanel>
</template>
