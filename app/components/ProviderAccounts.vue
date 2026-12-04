<script setup lang="ts">
defineProps<{ inline?: boolean }>()
</script>

<template>
  <SettingsSection>
    <ProviderAccount provider="qqmusic" :inline="inline" />
    <ProviderAccount provider="netease" :inline="inline" />
  </SettingsSection>
</template>
