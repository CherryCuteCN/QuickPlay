<script setup lang="ts">
defineProps<{
  title: string
}>()
</script>

<template>
  <UDashboardPanel class="qp-panel" :ui="{ body: 'px-10 pt-2 pb-10' }">
    <template #header>
      <h1 class="qp-heading qp-heading-page">
        {{ title }}
      </h1>
    </template>

    <template #body>
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-10">
        <slot />
      </div>
    </template>
  </UDashboardPanel>
</template>
