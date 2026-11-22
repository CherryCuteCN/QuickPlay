<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

useHead({
  title: '设置',
  htmlAttrs: { class: 'qp-glass' },
})

const colorMode = useColorMode()

if (import.meta.client) {
  watch(() => colorMode.value === 'dark', (dark) => {
    window.quickplay?.setWindowChrome(dark)
  }, { immediate: true })
}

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
  <div class="settings-shell">
    <div class="qp-window-drag" />

    <UDashboardGroup
      class="settings-frame"
      storage="local"
      storage-key="quickplay-settings"
      unit="px"
    >
      <UDashboardSidebar
        id="settings"
        class="qp-sidebar"
        :default-size="260"
        :min-size="220"
        :max-size="360"
        :toggle="false"
        resizable
        :ui="{ body: 'px-3 py-3 gap-2' }"
      >
        <span class="qp-heading">设置</span>
        <UNavigationMenu
          :items="items"
          orientation="vertical"
          color="neutral"
          class="w-full"
        />
      </UDashboardSidebar>

      <slot />
    </UDashboardGroup>
  </div>
</template>

<style>
html.qp-glass,
html.qp-glass body,
html.qp-glass #__nuxt {
  background: transparent !important;
  background-color: transparent !important;
}

.settings-shell {
  /* Matches TITLE_BAR_HEIGHT in electron/windows.ts. */
  --qp-titlebar-height: 64px;
  display: flex;
  flex-direction: column;
  height: 100dvh;
  min-height: 100dvh;
  background: color-mix(in srgb, white 28%, transparent);
}

html.dark .settings-shell {
  background: color-mix(in srgb, #0c0c0e 42%, transparent);
}

.settings-shell .qp-window-drag {
  height: var(--qp-titlebar-height);
  min-height: var(--qp-titlebar-height);
  flex: 0 0 var(--qp-titlebar-height);
  width: 100%;
  background: transparent;
  -webkit-app-region: drag;
  app-region: drag;
}

.settings-shell .settings-frame {
  position: relative !important;
  inset: auto !important;
  flex: 1 1 auto;
  min-height: 0;
  height: auto !important;
  width: 100%;
  background: transparent !important;
}

.settings-shell .qp-sidebar,
.settings-shell .qp-panel {
  min-height: 0 !important;
  background: transparent !important;
}

.settings-shell .qp-sidebar {
  display: flex !important;
  border-inline-end: 1px solid color-mix(in srgb, white 36%, transparent);
}

html.dark .settings-shell .qp-sidebar {
  border-inline-end-color: color-mix(in srgb, white 14%, transparent);
}

.settings-shell .qp-heading {
  display: flex;
  align-items: center;
  min-height: 3rem;
  padding-inline: 1.25rem;
  font-size: 1rem;
  font-weight: 500;
  color: var(--ui-text-muted);
}

.settings-shell .qp-heading-page {
  padding-inline: 2.5rem;
  font-size: 1.75rem;
  font-weight: 600;
  color: var(--ui-text-highlighted);
}

.settings-shell .qp-glass-surface,
.settings-shell [data-slot="link"][data-active]::before,
.settings-shell [data-slot="link"]:hover::before {
  background: color-mix(in srgb, white 42%, transparent) !important;
  border-color: color-mix(in srgb, white 50%, transparent) !important;
  box-shadow: inset 0 1px 0 color-mix(in srgb, white 65%, transparent);
  backdrop-filter: blur(22px) saturate(1.5);
  -webkit-backdrop-filter: blur(22px) saturate(1.5);
}

html.dark .settings-shell .qp-glass-surface,
html.dark .settings-shell [data-slot="link"][data-active]::before,
html.dark .settings-shell [data-slot="link"]:hover::before {
  background: color-mix(in srgb, white 12%, transparent) !important;
  border-color: color-mix(in srgb, white 16%, transparent) !important;
  box-shadow: inset 0 1px 0 color-mix(in srgb, white 18%, transparent);
}

.settings-shell [data-slot="link"] {
  min-height: 2.75rem;
  padding-inline: 0.85rem;
  font-size: 1rem;
}

.settings-shell .qp-heading,
.settings-shell [data-slot="body"],
.settings-shell [data-slot="link"] {
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
</style>
