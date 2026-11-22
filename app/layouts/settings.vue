<script setup lang="ts">
useHead({
  title: 'QuickPlay Setting',
  htmlAttrs: { class: 'qp-glass' },
})

const colorMode = useColorMode()
const route = useRoute()

function themePreference(): 'system' | 'light' | 'dark' {
  if (colorMode.preference === 'light' || colorMode.preference === 'dark')
    return colorMode.preference
  return 'system'
}

if (import.meta.client) {
  watch(themePreference, (preference) => {
    window.quickplay?.setWindowChrome(preference)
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
      <span class="text-[15px] font-semibold text-highlighted">QuickPlay Setting</span>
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

<style src="~/assets/css/settings/shell.css"></style>
