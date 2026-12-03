<script setup lang="ts">
const props = defineProps<{
  label: string
  modelValue: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()
</script>

<template>
  <button
    type="button"
    role="switch"
    class="qp-settings-switch-row"
    :aria-checked="props.modelValue"
    :aria-label="props.label"
    :disabled="props.disabled"
    @click="emit('update:modelValue', !props.modelValue)"
  >
    <span class="qp-settings-switch-copy">
      <span class="qp-settings-switch-label">{{ props.label }}</span>
      <slot />
    </span>
    <span class="qp-settings-switch-track" aria-hidden="true">
      <span class="qp-settings-switch-knob" />
    </span>
  </button>
</template>

<style scoped>
.qp-settings-switch-row {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 16px 20px;
  border: 0;
  background: transparent;
  color: var(--ui-text-highlighted);
  font: inherit;
  text-align: start;
  cursor: pointer;
  user-select: none;
}

.qp-settings-switch-row:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: -2px;
}

.qp-settings-switch-row:disabled {
  opacity: 0.5;
  cursor: default;
}

.qp-settings-switch-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.qp-settings-switch-label {
  font-size: 14.5px;
  font-weight: 600;
}

.qp-settings-switch-track {
  position: relative;
  display: block;
  width: 40px;
  height: 24px;
  flex: none;
  border-radius: 999px;
  background: var(--ui-border-accented);
  transition: background-color 0.18s ease;
}

.qp-settings-switch-row[aria-checked='true'] .qp-settings-switch-track {
  background: var(--ui-primary);
}

.qp-settings-switch-knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--ui-text-highlighted);
  box-shadow: 0 1px 2px var(--qp-shadow);
  transition: transform 0.18s ease;
}

.qp-settings-switch-row[aria-checked='true'] .qp-settings-switch-knob {
  background: var(--ui-text-inverted);
  transform: translateX(16px);
}
</style>
