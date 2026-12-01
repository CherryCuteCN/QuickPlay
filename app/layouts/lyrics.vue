<script setup lang="ts">
const { t } = useI18n()

useHead({
  title: () => t('lyrics.title'),
  htmlAttrs: { class: 'qp-glass' },
})
</script>

<template>
  <div class="qp-lyrics-body">
    <slot />
  </div>
</template>

<style src="~/assets/css/lyrics.css"></style>
