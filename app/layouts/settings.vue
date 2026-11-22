<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

useHead({ title: '设置' })

const items: NavigationMenuItem[][] = [[
  {
    label: '外观',
    icon: 'i-lucide-palette',
    to: '/settings/appearance',
  },
  {
    label: '提供商',
    icon: 'i-lucide-blocks',
    to: '/settings/providers',
  },
  {
    label: '关于',
    icon: 'i-lucide-info',
    to: '/settings/about',
  },
]]
</script>

<template>
  <UDashboardGroup
    class="h-dvh"
    storage="local"
    storage-key="quickplay-settings"
    unit="px"
  >
    <UDashboardSidebar
      id="settings"
      :default-size="240"
      :min-size="200"
      :max-size="320"
      :toggle="false"
      resizable
      :ui="{ root: 'flex' }"
    >
      <template #header>
        <span class="text-sm font-semibold">设置</span>
      </template>

      <UNavigationMenu
        :items="items"
        orientation="vertical"
        class="w-full"
      />
    </UDashboardSidebar>

    <slot />
  </UDashboardGroup>
</template>
