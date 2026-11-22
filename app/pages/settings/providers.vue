<script setup lang="ts">
import { providers } from '@quickplay/providers'

definePageMeta({ layout: 'settings' })
</script>

<template>
  <SettingsPanel title="提供商">
    <p v-if="providers.length === 0" class="text-[15px] text-muted">
      还没有提供商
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
