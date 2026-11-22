<script setup lang="ts">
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

// Window controls eat into the title bar differently per platform.
const platform = ref<'mac' | 'win' | 'other'>('other')
onMounted(() => {
  const ua = navigator.userAgent
  platform.value = ua.includes('Mac') ? 'mac' : ua.includes('Windows') ? 'win' : 'other'
})

const route = useRoute()

const items = [
  { label: '外观', icon: 'i-lucide-palette', to: '/settings/appearance' },
  { label: '提供商', icon: 'i-lucide-blocks', to: '/settings/providers' },
  { label: '关于', icon: 'i-lucide-info', to: '/settings/about' },
]
</script>

<template>
  <div class="settings-shell" :class="`qp-platform-${platform}`">
    <header class="qp-titlebar">
      <span class="qp-titlebar-label">设置</span>
    </header>

    <div class="qp-body">
      <aside class="qp-rail">
        <nav class="qp-rail-nav">
          <NuxtLink
            v-for="item in items"
            :key="item.to"
            :to="item.to"
            class="qp-nav"
            :class="{ 'qp-nav-active': route.path === item.to }"
          >
            <UIcon
              :name="item.icon"
              class="qp-nav-icon"
            />
            <span>{{ item.label }}</span>
          </NuxtLink>
        </nav>
      </aside>

      <main class="qp-content">
        <slot />
      </main>
    </div>
  </div>
</template>

<style>
html.qp-glass,
html.qp-glass body,
html.qp-glass #__nuxt {
  height: 100%;
  overflow: hidden;
  background: transparent !important;
  background-color: transparent !important;
}

.settings-shell {
  /* Matches TITLE_BAR_HEIGHT in electron/windows.ts. */
  --qp-titlebar-height: 64px;
  --qp-radius-window: 30px;
  --qp-radius-card: 22px;
  --qp-radius-item: 16px;

  /* Glass is nearly clear on purpose: the OS vibrancy material already blurs
     whatever is behind the window, so any tint here only washes those colors
     out. Structure comes from borders + shadows instead of fill. */
  --qp-glass-bg: color-mix(in srgb, white 1.5%, transparent);
  --qp-glass-card-bg: color-mix(in srgb, white 3%, transparent);
  --qp-glass-bg-raised: color-mix(in srgb, white 12%, transparent);
  --qp-glass-border: color-mix(in srgb, white 24%, transparent);
  --qp-glass-highlight: inset 0 1px 0 color-mix(in srgb, white 34%, transparent);
  --qp-glass-shadow: 0 26px 60px -48px rgb(15 15 20 / 16%);
  --qp-chip-bg: color-mix(in srgb, white 6%, transparent);
  --qp-chip-highlight: inset 0 1px 0 color-mix(in srgb, white 16%, transparent);
  --qp-inset-bg: color-mix(in srgb, white 1%, transparent);
  --qp-row-hover: color-mix(in srgb, white 5%, transparent);
  --qp-divider: color-mix(in srgb, white 9%, transparent);
  --qp-scroll-thumb: color-mix(in srgb, black 12%, transparent);

  display: flex;
  flex-direction: column;
  height: 100dvh;
  min-height: 100dvh;
  /* Fully clear: Electron's vibrancy / acrylic material is what shows through. */
  background: transparent;
  color: var(--ui-text);
}

html.dark .settings-shell {
  background: transparent;
  --qp-glass-bg: color-mix(in srgb, white 1.5%, transparent);
  --qp-glass-card-bg: color-mix(in srgb, white 2.5%, transparent);
  --qp-glass-bg-raised: color-mix(in srgb, white 8%, transparent);
  --qp-glass-border: color-mix(in srgb, white 10%, transparent);
  --qp-glass-highlight: inset 0 1px 0 color-mix(in srgb, white 12%, transparent);
  --qp-glass-shadow: 0 26px 60px -30px rgb(0 0 0 / 45%);
  --qp-chip-bg: color-mix(in srgb, white 4%, transparent);
  --qp-chip-highlight: inset 0 1px 0 color-mix(in srgb, white 10%, transparent);
  --qp-inset-bg: color-mix(in srgb, white 1.5%, transparent);
  --qp-row-hover: color-mix(in srgb, white 4%, transparent);
  --qp-divider: color-mix(in srgb, white 7%, transparent);
  --qp-scroll-thumb: color-mix(in srgb, white 16%, transparent);
}

.settings-shell .qp-titlebar {
  display: flex;
  align-items: center;
  flex: 0 0 var(--qp-titlebar-height);
  height: var(--qp-titlebar-height);
  /* Clear of the macOS traffic lights; harmless where they don't exist. */
  padding-inline: 92px 20px;
  -webkit-app-region: drag;
  app-region: drag;
}

/* Windows/Linux keep native window buttons at the top-right of the overlay. */
.settings-shell.qp-platform-win .qp-titlebar {
  padding-inline: 20px 148px;
}

.settings-shell .qp-titlebar-label {
  font-size: 0.8125rem;
  font-weight: 500;
  letter-spacing: 0.01em;
  color: var(--ui-text-muted);
}

.settings-shell .qp-body {
  display: flex;
  flex: 1 1 auto;
  gap: 14px;
  min-height: 0;
  padding: 0 16px 16px;
}

.settings-shell .qp-rail,
.settings-shell .qp-content {
  background: var(--qp-glass-bg);
  border: 1px solid var(--qp-glass-border);
  box-shadow: var(--qp-glass-highlight), var(--qp-glass-shadow);
  /* No backdrop-filter: the OS vibrancy material already blurs the desktop
     behind the window. Blurring a second time here just drains the color. */
}

.settings-shell .qp-rail {
  display: flex;
  flex-direction: column;
  flex: 0 0 236px;
  width: 236px;
  min-height: 0;
  padding: 12px;
  border-radius: var(--qp-radius-window);
}

.settings-shell .qp-rail-nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
  overflow-y: auto;
}

.settings-shell .qp-nav {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  height: 2.6rem;
  padding-inline: 0.8rem;
  border-radius: var(--qp-radius-item);
  font-size: 0.9375rem;
  color: var(--ui-text-muted);
  transition: background-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
  -webkit-app-region: no-drag;
  app-region: no-drag;
}

.settings-shell .qp-nav:hover {
  background: var(--qp-row-hover);
  color: var(--ui-text);
}

.settings-shell .qp-nav-active {
  background: var(--qp-glass-bg-raised);
  color: var(--ui-text-highlighted);
  font-weight: 500;
  box-shadow: var(--qp-glass-highlight), 0 1px 2px rgb(15 15 20 / 8%);
}

.settings-shell .qp-nav-icon {
  flex: 0 0 auto;
  font-size: 1.05rem;
  color: currentColor;
  opacity: 0.85;
}

.settings-shell .qp-nav:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}

.settings-shell .qp-nav-active .qp-nav-icon {
  opacity: 1;
}

.settings-shell .qp-content {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-radius: var(--qp-radius-window);
  overflow: hidden;
}

/* Page scaffold — used by SettingsPanel. */
.settings-shell .qp-page {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  height: 100%;
}

.settings-shell .qp-page-header {
  flex: 0 0 auto;
  padding: 30px 34px 16px;
  -webkit-app-region: no-drag;
  app-region: no-drag;
}

.settings-shell .qp-page-title {
  font-size: 1.5rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--ui-text-highlighted);
}

.settings-shell .qp-page-subtitle {
  margin-top: 0.35rem;
  font-size: 0.8125rem;
  line-height: 1.5;
  color: var(--ui-text-muted);
}

.settings-shell .qp-page-body {
  flex: 1 1 auto;
  min-height: 0;
  padding: 8px 34px 34px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--qp-scroll-thumb) transparent;
}

.settings-shell .qp-page-body::-webkit-scrollbar {
  width: 12px;
}

.settings-shell .qp-page-body::-webkit-scrollbar-thumb {
  background: var(--qp-scroll-thumb);
  background-clip: content-box;
  border: 4px solid transparent;
  border-radius: 999px;
}

.settings-shell .qp-page-inner {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

/* Shared glass card for page content. No backdrop-filter here on purpose:
   nesting it inside the already-blurred content pane just muddies the tint. */
.settings-shell .qp-glass-surface {
  background: var(--qp-glass-card-bg);
  border: 1px solid var(--qp-glass-border);
  border-radius: var(--qp-radius-card);
  box-shadow: var(--qp-glass-highlight), 0 14px 34px -28px rgb(15 15 20 / 32%);
}

.settings-shell .qp-section-title {
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--ui-text-highlighted);
}

.settings-shell .qp-section-hint {
  margin-top: 0.3rem;
  font-size: 0.8125rem;
  line-height: 1.6;
  color: var(--ui-text-muted);
}

.settings-shell .qp-inset {
  background: var(--qp-inset-bg);
  border-radius: var(--qp-radius-item);
  box-shadow: inset 0 1px 0 var(--qp-chip-highlight);
}

.settings-shell .qp-chip {
  background: var(--qp-chip-bg);
  box-shadow: var(--qp-chip-highlight);
}

.settings-shell .qp-row:hover {
  background: var(--qp-row-hover);
}

.settings-shell .qp-divider {
  border-color: var(--qp-divider);
}
</style>
