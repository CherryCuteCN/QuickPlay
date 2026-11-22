<script setup lang="ts">
definePageMeta({ layout: 'settings' })

// The settings route is only ever reached as a redirect target.
await navigateTo('/settings/appearance', { replace: true })
</script>

<template>
  <section />
</template>
