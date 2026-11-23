<script setup lang="ts">
const { t } = useI18n()

useHead({
  title: () => t('search.title'),
  htmlAttrs: { class: 'qp-glass' },
})

const platform = ref<'mac' | 'win' | 'other' | ''>('')
const root = ref<HTMLElement | null>(null)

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

let reported = 0
let resizeObserver: ResizeObserver | undefined
let measureFrame = 0

function publishHeight(): void {
  cancelAnimationFrame(measureFrame)
  measureFrame = requestAnimationFrame(() => {
    const el = root.value
    const api = window.quickplay?.search
    if (!el || !api)
      return
    const next = Math.ceil(el.getBoundingClientRect().height)
    if (next < 1 || next === reported)
      return
    reported = next
    api.resize(next)
  })
}

onMounted(() => {
  platform.value = shellPlatform()
  const el = root.value
  if (!el)
    return
  resizeObserver = new ResizeObserver(() => {
    publishHeight()
  })
  resizeObserver.observe(el)
  publishHeight()
  void document.fonts.ready.then(() => {
    publishHeight()
  })
})

onBeforeUnmount(() => {
  cancelAnimationFrame(measureFrame)
  resizeObserver?.disconnect()
})
</script>

<template>
  <div
    ref="root"
    class="qp-search text-highlighted antialiased"
    :data-platform="platform || undefined"
  >
    <slot />
  </div>
</template>

<style src="~/assets/css/search.css"></style>
