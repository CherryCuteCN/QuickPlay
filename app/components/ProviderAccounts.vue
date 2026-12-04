<script setup lang="ts">
import { providerIds } from '@quickplay/providers/registry'
defineProps<{ inline?: boolean }>()
</script>

<template>
  <SettingsSection>
    <ProviderAccount v-for="provider in providerIds" :key="provider" :provider="provider" :inline="inline" />
  </SettingsSection>
</template>
