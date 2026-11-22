<script setup lang="ts">
definePageMeta({ layout: 'settings' })

await navigateTo('/settings/appearance', { replace: true })
</script>

<template>
  <UDashboardPanel />
</template>
