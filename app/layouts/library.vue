<script setup lang="ts">
/**
 * The library sheet's shell.
 *
 * The sheet is a fixed-height sidebar whose list scrolls inside it, so this
 * layout deliberately does *not* measure itself: a content-driven height here
 * would try to grow to 500 rows, and measuring a `height: 100%` element would
 * report the window's own height back to the process that just set it.
 * The main process owns the height (see the window module); the page only fills it.
 */

const { t } = useI18n()
const platform = ref<'mac' | 'win' | 'other'>()

onMounted(() => {
  const native = window.quickplay?.platform
  if (native === 'darwin')
    platform.value = 'mac'
  else if (native === 'win32')
    platform.value = 'win'
  else
    platform.value = 'other'
})

useHead({
  title: () => t('library.title'),
  htmlAttrs: { class: 'qp-glass' },
})
</script>

<template>
  <div class="qp-library-body" :data-platform="platform">
    <slot />
  </div>
</template>

<style src="~/assets/css/library.css"></style>
