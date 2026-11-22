<script setup lang="ts">
definePageMeta({ layout: 'settings' })

const versions = computed(() => {
  if (!import.meta.client)
    return null
  return window.quickplay?.versions ?? null
})

const rows = computed(() => {
  if (!versions.value)
    return []
  return [
    { label: 'Electron', value: versions.value.electron },
    { label: 'Chrome', value: versions.value.chrome },
    { label: 'Node', value: versions.value.node },
  ]
})
</script>

<template>
  <UDashboardPanel>
    <template #header>
      <UDashboardNavbar title="关于" :toggle="false" />
    </template>

    <template #body>
      <div class="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <div>
          <h2 class="text-lg font-semibold">
            QuickPlay
          </h2>
          <p class="mt-1 text-sm text-muted">
            桌面播放器。
          </p>
        </div>
        <UCard>
          <dl class="flex flex-col gap-3 text-sm">
            <div v-for="row in rows" :key="row.label" class="flex items-center justify-between gap-4">
              <dt class="text-muted">
                {{ row.label }}
              </dt>
              <dd class="font-medium">
                {{ row.value || '—' }}
              </dd>
            </div>
          </dl>
        </UCard>
      </div>
    </template>
  </UDashboardPanel>
</template>
