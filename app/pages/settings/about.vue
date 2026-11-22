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
  <SettingsPanel
    title="关于"
    subtitle="版本信息与运行环境。"
  >
    <section class="qp-glass-surface qp-about-card">
      <span class="qp-about-mark qp-chip">
        <UIcon name="i-lucide-play" />
      </span>
      <div>
        <h2 class="qp-about-name">
          QuickPlay
        </h2>
        <p class="qp-about-desc">
          桌面播放器。
        </p>
      </div>
    </section>

    <section v-if="rows.length" class="qp-glass-surface qp-about-versions">
      <div
        v-for="row in rows"
        :key="row.label"
        class="qp-about-row"
      >
        <span class="qp-about-label">{{ row.label }}</span>
        <span class="qp-about-value">{{ row.value || '—' }}</span>
      </div>
    </section>
  </SettingsPanel>
</template>

<style scoped>
.qp-about-card {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 22px;
}

.qp-about-mark {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 3.4rem;
  height: 3.4rem;
  border-radius: var(--qp-radius-card);
  font-size: 1.5rem;
  color: var(--ui-text-highlighted);
}

.qp-about-name {
  font-size: 1.0625rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--ui-text-highlighted);
}

.qp-about-desc {
  margin-top: 0.15rem;
  font-size: 0.8125rem;
  color: var(--ui-text-muted);
}

.qp-about-versions {
  padding: 6px;
}

.qp-about-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 13px 16px;
  border-radius: var(--qp-radius-item);
  font-size: 0.875rem;
}

.qp-about-row + .qp-about-row {
  border-top: 1px solid var(--qp-divider);
  border-radius: 0;
}

.qp-about-label {
  color: var(--ui-text-muted);
}

.qp-about-value {
  font-variant-numeric: tabular-nums;
  font-weight: 500;
  color: var(--ui-text-highlighted);
}
</style>
