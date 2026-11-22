<script setup lang="ts">
defineProps<{
  title: string
  subtitle?: string
}>()
</script>

<template>
  <section class="qp-page">
    <header class="qp-page-header">
      <h1 class="qp-page-title">
        {{ title }}
      </h1>
      <p v-if="subtitle" class="qp-page-subtitle">
        {{ subtitle }}
      </p>
    </header>

    <div class="qp-page-body">
      <div class="qp-page-inner">
        <slot />
      </div>
    </div>
  </section>
</template>
