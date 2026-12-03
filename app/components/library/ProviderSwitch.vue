<script setup lang="ts">
import { libraryProviderIds, type LibraryProviderId } from '#shared/library'

const props = defineProps<{ provider: LibraryProviderId }>()
const emit = defineEmits<{ select: [provider: LibraryProviderId] }>()
const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const items = computed(() => libraryProviderIds.map(value => ({
  value,
  label: t(`library.providers.${value}`),
})))
const switchLabel = computed(() => t('library.switchPlatform', {
  provider: t(`library.providers.${props.provider}`),
}))
const menuContent = computed(() => ({
  align: 'start' as const,
  sideOffset: 5,
  'aria-label': t('library.platformGroup'),
}))
</script>

<template>
  <USelect
    v-model:open="open"
    :model-value="provider"
    :items="items"
    :content="menuContent"
    :aria-label="switchLabel"
    :title="switchLabel"
    color="neutral"
    variant="soft"
    size="xs"
    class="qp-lib-platform-chip shrink-0 rounded-full"
    :ui="{ content: 'qp-lib-platform-menu', trailingIcon: 'size-3' }"
    @update:model-value="emit('select', $event)"
  >
    <template #leading>
      <QQIcon v-if="provider === 'qqmusic'" class="size-3.5 shrink-0" />
      <UIcon v-else name="i-lucide-radio" class="size-3.5 shrink-0" aria-hidden="true" />
    </template>
    <template #item-leading="{ item }">
      <QQIcon v-if="item.value === 'qqmusic'" class="size-3.5 shrink-0" />
      <UIcon v-else name="i-lucide-radio" class="size-3.5 shrink-0" aria-hidden="true" />
    </template>
  </USelect>
</template>
