<script setup lang="ts">
import gsap from 'gsap'
import { motionReduced, settingsMotion } from '~/utils/motion'
import { toThemePreference } from '~/utils/theme'
import { settingsNav } from '~/utils/settings-nav'

const { t } = useI18n()

useHead({
  title: () => t('settings.shell.title'),
  htmlAttrs: { class: 'qp-glass' },
})

const colorMode = useColorMode()
const route = useRoute()

watch(() => toThemePreference(colorMode.preference), (preference, previous) => {
  if (preference === previous)
    return
  window.quickplay?.setWindowChrome(preference)
})

// Traffic lights (macOS) and the native window buttons (Windows/Linux) sit in
// the top strip, so the drag region has to keep clear of them.
// Empty until mounted so the dark shell keeps the translucent wash. `other`
// is the opaque fallback and is only for systems without a glass material.
const platform = ref<'mac' | 'win' | 'other' | ''>('')

function shellPlatform(): 'mac' | 'win' | 'other' {
  const native = window.quickplay?.platform
  if (native === 'darwin')
    return 'mac'
  if (native === 'win32')
    return 'win'
  if (native)
    return 'other'
  const ua = navigator.userAgent
  if (ua.includes('Mac'))
    return 'mac'
  if (ua.includes('Windows'))
    return 'win'
  return 'other'
}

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
  platform.value = shellPlatform()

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
    :data-platform="platform || undefined"
  >
    <header
      class="qp-drag qp-topbar flex h-16 shrink-0 items-center justify-end pe-(--qp-gutter)"
      :class="platform === 'mac' ? 'ps-[76px]' : 'ps-4'"
    >
      <span class="text-[15px] font-semibold text-highlighted">{{ t('settings.shell.title') }}</span>
    </header>

    <div class="flex min-h-0 flex-1">
      <aside class="qp-side flex w-64 shrink-0 flex-col">
        <nav ref="nav" class="relative flex flex-1 flex-col gap-1.5 px-4 pt-2" :aria-label="t('settings.shell.nav')">
          <span ref="indicator" class="qp-nav-indicator" aria-hidden="true" />
          <NuxtLink
            v-for="item in settingsNav"
            :key="item.to"
            :to="item.to"
            class="qp-nav"
            :aria-current="isCurrent(item.to) ? 'page' : undefined"
          >
            <UIcon
              :name="item.icon"
              class="qp-nav-icon size-5 shrink-0"
            />
            <span>{{ t(item.labelKey) }}</span>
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
