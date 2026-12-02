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

useHead({
  title: () => t('library.title'),
  htmlAttrs: { class: 'qp-glass' },
})
</script>

<template>
  <div class="qp-library-body">
    <slot />
  </div>
</template>

<style src="~/assets/css/library.css"></style>
