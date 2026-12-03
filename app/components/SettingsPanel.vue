<script setup lang="ts">
import { extensionSurfacePath, extensionSurfaces } from '@quickplay/plugins'
defineProps<{
  title: string
}>()
const path = useRoute().path.replace(/\/$/, '')
const surface = extensionSurfaces.find(surface => surface !== 'settings.plugins' && extensionSurfacePath(surface) === path)
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col">
    <header class="qp-drag shrink-0 px-(--qp-gutter) pt-2 pb-7">
      <h1 class="text-3xl leading-none font-bold text-highlighted">
        {{ title }}
      </h1>
    </header>

    <div class="qp-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-(--qp-gutter) pb-10">
      <slot />
      <PluginExtensionSurface v-if="surface" :surface="surface" />
    </div>
  </section>
</template>
