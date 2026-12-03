<script setup lang="ts">
import { settingsHome } from '~/utils/settings-nav'

definePageMeta({ layout: 'settings' })

await navigateTo(settingsHome, { replace: true })
</script>

<template>
  <section />
</template>
