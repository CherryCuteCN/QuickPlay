<script setup lang="ts">
import type { ExtensionSurface, InstalledPlugin, PluginUiBounds, PluginUiStatus } from '@quickplay/plugins'

const props = defineProps<{ plugin: InstalledPlugin, surface: ExtensionSurface }>()
const { t } = useI18n()
const slot = ref<HTMLElement | null>(null)
const token = ref<string | null>(null)
const height = ref(360)
const busy = ref(false)
const failed = ref(false)
let frame = 0
let previousBounds = ''
let revoked = false
let offStatus: (() => void) | undefined
let resizeObserver: ResizeObserver | undefined

function measureSlot(element: HTMLElement): PluginUiBounds | null {
  const box = element.getBoundingClientRect()
  const viewport = element.closest('.qp-scroll')?.getBoundingClientRect()
  const left = Math.max(box.left + 1, viewport?.left ?? 0, 0)
  const top = Math.max(box.top + 1, viewport?.top ?? 0, 0)
  const right = Math.min(box.right - 1, viewport?.right ?? window.innerWidth, window.innerWidth)
  const bottom = Math.min(box.bottom - 1, viewport?.bottom ?? window.innerHeight, window.innerHeight)
  if (right <= left || bottom <= top || document.hidden)
    return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

function scheduleBounds(): void {
  if (!token.value || frame)
    return
  frame = requestAnimationFrame(() => {
    frame = 0
    if (!token.value)
      return
    const bounds = slot.value ? measureSlot(slot.value) : null
    const signature = JSON.stringify(bounds)
    if (signature !== previousBounds) {
      previousBounds = signature
      window.quickplay?.plugins?.placePluginUi(token.value, bounds)
    }
  })
}

function clear(): void {
  token.value = null
  height.value = 360
  previousBounds = ''
}

function close(): void {
  if (token.value)
    window.quickplay?.plugins?.closePluginUi(token.value)
  clear()
  failed.value = false
}

function statusChanged(status: PluginUiStatus): void {
  if (status.token !== token.value)
    return
  if (status.kind === 'resize') {
    height.value = status.height
    return
  }
  clear()
  failed.value = status.failed
}

async function open(): Promise<void> {
  const api = window.quickplay?.plugins
  if (!api || busy.value)
    return
  busy.value = true
  failed.value = false
  try {
    const next = await api.openPluginUi(props.plugin.id, props.surface)
    if (revoked) {
      if (next)
        api.closePluginUi(next)
      return
    }
    token.value = next
    failed.value = next === null
  }
  catch {
    failed.value = true
  }
  finally {
    busy.value = false
  }
}

watch(slot, (element) => {
  resizeObserver?.disconnect()
  if (element && resizeObserver) {
    resizeObserver.observe(element)
    const viewport = element.closest('.qp-scroll')
    if (viewport)
      resizeObserver.observe(viewport)
  }
  scheduleBounds()
})

onMounted(() => {
  offStatus = window.quickplay?.plugins?.onPluginUiStatus(statusChanged)
  resizeObserver = new ResizeObserver(scheduleBounds)
  window.addEventListener('resize', scheduleBounds)
  window.addEventListener('scroll', scheduleBounds, true)
  document.addEventListener('visibilitychange', scheduleBounds)
})

onBeforeUnmount(() => {
  revoked = true
  close()
  cancelAnimationFrame(frame)
  offStatus?.()
  resizeObserver?.disconnect()
  window.removeEventListener('resize', scheduleBounds)
  window.removeEventListener('scroll', scheduleBounds, true)
  document.removeEventListener('visibilitychange', scheduleBounds)
})
</script>

<template>
  <article class="space-y-3 rounded-lg border border-default p-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="break-all font-medium">{{ plugin.name }}</h3>
      <UButton v-if="!token" size="sm" color="neutral" variant="outline" :loading="busy" @click="open">
        {{ t('settings.plugins.openPanel') }}
      </UButton>
      <UButton v-else size="sm" color="neutral" variant="ghost" @click="close">
        {{ t('settings.plugins.closePanel') }}
      </UButton>
    </div>
    <div
      v-if="token"
      ref="slot"
      :style="{ height: `${height}px` }"
      class="min-h-0 w-full rounded-md border border-default"
      role="region"
      :aria-label="plugin.name"
    />
    <p v-if="failed" role="alert" class="text-sm text-error">{{ t('settings.plugins.panelError') }}</p>
  </article>
</template>
