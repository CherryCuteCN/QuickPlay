<script setup lang="ts">
useHead({
  title: 'QuickPlay Setting',
  htmlAttrs: { class: 'qp-glass' },
})

const colorMode = useColorMode()
const route = useRoute()

if (import.meta.client) {
  watch(() => colorMode.value === 'dark', (dark) => {
    window.quickplay?.setWindowChrome(dark)
  }, { immediate: true })
}

// Traffic lights (macOS) and the native window buttons (Windows/Linux) sit in
// the top strip, so the drag region has to keep clear of them.
const platform = ref<'mac' | 'win' | 'other'>('other')

onMounted(() => {
  const ua = navigator.userAgent
  platform.value = ua.includes('Mac') ? 'mac' : ua.includes('Windows') ? 'win' : 'other'
})

const items = [
  { label: '外观', icon: 'i-lucide-palette', to: '/settings/appearance' },
  { label: '提供商', icon: 'i-lucide-blocks', to: '/settings/providers' },
  { label: '关于', icon: 'i-lucide-info', to: '/settings/about' },
]

function isCurrent(to: string) {
  return route.path === to
}
</script>

<template>
  <div
    class="qp-shell flex h-dvh flex-col overflow-hidden text-default antialiased"
    :data-platform="platform"
  >
    <header
      class="qp-drag qp-topbar flex h-16 shrink-0 items-center justify-end pe-(--qp-gutter)"
      :class="platform === 'mac' ? 'ps-[76px]' : 'ps-4'"
    >
      <span class="text-[15px] font-medium tracking-tight text-highlighted">QuickPlay Setting</span>
    </header>

    <div class="flex min-h-0 flex-1">
      <aside class="qp-side flex w-64 shrink-0 flex-col">
        <nav class="flex flex-1 flex-col gap-1.5 px-4 pt-2" aria-label="设置">
          <NuxtLink
            v-for="item in items"
            :key="item.to"
            :to="item.to"
            class="qp-nav"
            :aria-current="isCurrent(item.to) ? 'page' : undefined"
          >
            <UIcon
              :name="item.icon"
              class="qp-nav-icon size-5 shrink-0"
            />
            <span>{{ item.label }}</span>
          </NuxtLink>
        </nav>
      </aside>

      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <slot />
      </div>
    </div>
  </div>
</template>

<style>
/* Electron owns the window material: macOS vibrancy / Windows acrylic. The
   document has to stay fully transparent for that surface to show through. */
html.qp-glass,
html.qp-glass body,
html.qp-glass #__nuxt {
  height: 100%;
  overflow: hidden;
  background: transparent !important;
  background-color: transparent !important;
}

html.qp-glass {
  --ui-bg-elevated: rgb(15 15 25 / 4%);
  --qp-gutter: clamp(40px, 4vw, 64px);
  --qp-radius: 20px;
}

html.dark.qp-glass {
  --ui-bg-elevated: rgb(255 255 255 / 6%);
}

.qp-nav {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 14px;
  color: var(--ui-text-muted);
  font-size: 15px;
  font-weight: 500;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.qp-nav-icon {
  color: var(--ui-text-muted);
}

.qp-nav:hover {
  background: rgb(15 15 25 / 5%);
  color: var(--ui-text);
}

.dark .qp-nav:hover {
  background: rgb(255 255 255 / 6%);
}

.qp-nav[aria-current='page'] {
  background: color-mix(in srgb, var(--ui-primary) 16%, transparent);
  color: var(--ui-text-highlighted);
}

.qp-nav[aria-current='page'] .qp-nav-icon {
  color: var(--ui-primary);
}

.dark .qp-nav[aria-current='page'] {
  background: color-mix(in srgb, var(--ui-primary) 24%, transparent);
}

/* One radius, clipped with a real border. Inset shadows blur the corner. */
.qp-surface {
  overflow: hidden;
  border: 1px solid rgb(15 15 25 / 10%);
  border-radius: var(--qp-radius);
  background: rgb(255 255 255 / 55%);
}

.dark .qp-surface {
  border-color: rgb(255 255 255 / 12%);
  background: rgb(255 255 255 / 6%);
}

.qp-drag {
  -webkit-app-region: drag;
  app-region: drag;
  user-select: none;
}

.qp-drag :where(a, button, input, select, textarea, [role='button']) {
  -webkit-app-region: no-drag;
  app-region: no-drag;
}

.qp-shell[data-platform='win'] .qp-topbar {
  padding-inline-end: 148px;
}

.qp-scroll {
  scrollbar-color: rgb(15 15 25 / 18%) transparent;
  scrollbar-width: thin;
}

.dark .qp-scroll {
  scrollbar-color: rgb(255 255 255 / 20%) transparent;
}

.qp-scroll::-webkit-scrollbar {
  width: 12px;
}

.qp-scroll::-webkit-scrollbar-thumb {
  background: rgb(15 15 25 / 18%);
  background-clip: content-box;
  border: 4px solid transparent;
  border-radius: 999px;
}

.dark .qp-scroll::-webkit-scrollbar-thumb {
  background: rgb(255 255 255 / 20%);
  background-clip: content-box;
  border: 4px solid transparent;
  border-radius: 999px;
}
</style>
