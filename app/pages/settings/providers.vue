<script setup lang="ts">
import { providers } from '@quickplay/providers'

definePageMeta({ layout: 'settings' })
</script>

<template>
  <UDashboardPanel>
    <template #header>
      <UDashboardNavbar title="提供商" :toggle="false" />
    </template>

    <template #body>
      <div class="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <UEmpty
          v-if="providers.length === 0"
          icon="i-lucide-blocks"
          title="还没有提供商"
          description="已安装的播放提供商会显示在这里。"
        />
        <ul v-else class="flex flex-col gap-2">
          <li v-for="provider in providers" :key="provider.id">
            <UCard>
              <p class="font-medium">
                {{ provider.id }}
              </p>
            </UCard>
          </li>
        </ul>
      </div>
    </template>
  </UDashboardPanel>
</template>
