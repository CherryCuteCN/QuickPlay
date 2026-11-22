<script setup lang="ts">
import { settingsHome } from '~/utils/settings-nav'

definePageMeta({ layout: 'settings' })

// Server prerender has no desktop shell, so the client middleware cannot run.
await navigateTo(settingsHome, { replace: true })
</script>

<template>
  <section />
</template>
