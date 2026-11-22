<script setup lang="ts">
defineProps<{
  title: string
}>()
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col">
    <header class="qp-drag shrink-0 px-(--qp-gutter) pt-2 pb-7">
      <h1 class="text-3xl leading-none font-semibold tracking-[-0.03em] text-highlighted">
        {{ title }}
      </h1>
    </header>

    <div class="qp-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-(--qp-gutter) pb-10">
      <slot />
    </div>
  </section>
</template>
