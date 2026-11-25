<script setup lang="ts">
const { t } = useI18n()

useHead({
  title: () => t('player.title'),
  htmlAttrs: { class: 'qp-glass' },
})
</script>

<template>
  <div class="qp-player-body">
    <slot />
  </div>
</template>

<style src="~/assets/css/player.css"></style>
