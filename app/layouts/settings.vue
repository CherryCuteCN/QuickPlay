<script setup lang="ts">
import gsap from 'gsap'
import { motionReduced, settingsMotion } from '~/utils/motion'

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

const nav = ref<HTMLElement | null>(null)
const indicator = ref<HTMLElement | null>(null)
let resizeObserver: ResizeObserver | undefined

function measureIndicator() {
  const navEl = nav.value
  if (!navEl)
    return null
  const current = navEl.querySelector<HTMLElement>('[aria-current="page"]')
  if (!current)
    return null
  const navBox = navEl.getBoundingClientRect()
  const box = current.getBoundingClientRect()
  return {
    x: box.left - navBox.left,
    y: box.top - navBox.top,
    width: box.width,
    height: box.height,
  }
}

function snapIndicator() {
  const marker = indicator.value
  const box = measureIndicator()
  if (!marker || !box)
    return
  gsap.killTweensOf(marker, 'x,y,width,height')
  gsap.set(marker, box)
}

function moveIndicator() {
  const marker = indicator.value
  const box = measureIndicator()
  if (!marker || !box)
    return
  if (motionReduced()) {
    gsap.killTweensOf(marker)
    gsap.set(marker, { ...box, autoAlpha: 1 })
    return
  }
  gsap.to(marker, {
    ...box,
    autoAlpha: 1,
    duration: settingsMotion.duration,
    ease: settingsMotion.ease,
    overwrite: 'auto',
    force3D: false,
  })
}

watch(() => route.path, () => {
  void nextTick(moveIndicator)
})

onMounted(() => {
  const navEl = nav.value
  const marker = indicator.value
  if (!navEl || !marker)
    return

  const box = measureIndicator()
  if (box)
    gsap.set(marker, box)
  if (motionReduced())
    gsap.set(marker, { autoAlpha: 1 })
  else
    gsap.to(marker, { autoAlpha: 1, duration: 0.32, ease: 'power2.out' })

  resizeObserver = new ResizeObserver(() => snapIndicator())
  resizeObserver.observe(navEl)
  void document.fonts.ready.then(() => snapIndicator())
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  if (indicator.value)
    gsap.killTweensOf(indicator.value)
})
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
        <nav ref="nav" class="relative flex flex-1 flex-col gap-1.5 px-4 pt-2" aria-label="设置">
          <span ref="indicator" class="qp-nav-indicator" aria-hidden="true" />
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

      <div class="qp-stage min-h-0 min-w-0 flex-1">
        <slot />
      </div>
    </div>
  </div>
</template>

<style src="~/assets/css/settings/shell.css"></style>
