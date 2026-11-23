<script setup lang="ts">
import { providers } from '@quickplay/providers'

definePageMeta({ layout: 'settings' })

const { t } = useI18n()
</script>

<template>
  <SettingsPanel :title="t('settings.providers.title')">
    <p v-if="providers.length === 0" class="text-[15px] text-muted">
      {{ t('settings.providers.empty') }}
    </p>

    <SettingsSection v-else>
      <div
        v-for="provider in providers"
        :key="provider.id"
        class="border-b border-default px-5 py-4 text-[15px] text-highlighted last:border-b-0"
      >
        {{ provider.id }}
      </div>
    </SettingsSection>
  </SettingsPanel>
</template>
