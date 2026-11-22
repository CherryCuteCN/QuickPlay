<script setup lang="ts">
import { providers } from '@quickplay/providers'

definePageMeta({ layout: 'settings' })
</script>

<template>
  <SettingsPanel title="提供商">
    <UEmpty
      v-if="providers.length === 0"
      icon="i-lucide-blocks"
      title="还没有提供商"
      description="已安装的播放提供商会显示在这里。"
      class="qp-glass-surface rounded-2xl py-10"
    />
    <ul v-else class="qp-glass-surface overflow-hidden rounded-2xl border">
      <li
        v-for="provider in providers"
        :key="provider.id"
        class="border-b border-default px-5 py-4 text-base font-medium last:border-b-0"
      >
        {{ provider.id }}
      </li>
    </ul>
  </SettingsPanel>
</template>
