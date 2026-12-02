<script setup lang="ts">
definePageMeta({ layout: 'settings' })

const { t } = useI18n()
</script>

<template>
  <SettingsPanel :title="t('settings.providers.title')">
    <ProviderAccounts />
  </SettingsPanel>
</template>
