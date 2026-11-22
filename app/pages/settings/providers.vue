<script setup lang="ts">
import { providers } from '@quickplay/providers'

definePageMeta({ layout: 'settings' })
</script>

<template>
  <SettingsPanel
    title="提供商"
    subtitle="已安装的播放提供商会显示在这里。"
  >
    <section class="qp-glass-surface qp-provision">
      <UEmpty
        v-if="providers.length === 0"
        icon="i-lucide-blocks"
        title="还没有提供商"
        description="安装一个播放提供商后，它会出现在这里。"
        variant="naked"
        class="qp-empty"
      />

      <ul v-else class="qp-list">
        <li
          v-for="provider in providers"
          :key="provider.id"
          class="qp-list-row qp-row"
        >
          <span class="qp-list-avatar qp-chip">
            <UIcon name="i-lucide-blocks" />
          </span>
          <span class="qp-list-main">
            <span class="qp-list-title">{{ provider.id }}</span>
            <span class="qp-list-sub">已启用</span>
          </span>
        </li>
      </ul>
    </section>
  </SettingsPanel>
</template>

<style scoped>
.qp-provision {
  padding: 8px;
}

.qp-empty {
  padding: 44px 20px;
}

.qp-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.qp-list-row {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  padding: 12px 14px;
  border-radius: var(--qp-radius-item);
  transition: background-color 0.16s ease;
}

.qp-list-avatar {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 2.4rem;
  height: 2.4rem;
  border-radius: 12px;
  font-size: 1.05rem;
  color: var(--ui-text);
}

.qp-list-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.qp-list-title {
  font-size: 0.9375rem;
  font-weight: 500;
  color: var(--ui-text-highlighted);
}

.qp-list-sub {
  font-size: 0.75rem;
  color: var(--ui-text-muted);
}
</style>
