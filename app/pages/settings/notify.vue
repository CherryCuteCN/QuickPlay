<script setup lang="ts">
/**
 * Whether a new song announces itself on the desktop.
 *
 * The switch is the listener's; the two notes under it are the machine's. Keeping
 * them apart is the whole point of this page: a banner that never appears has
 * three possible causes — the switch is off, the host cannot post at all, or the
 * OS refused us — and a single toggle would leave the listener guessing which.
 *
 * The value lives in the main process because that is where the banner is posted
 * and where the OS's answer arrives; this page is a thin editor that reads it,
 * writes it, and follows broadcasts so a refusal that happens while the page is
 * open shows up without a reload.
 */

import type { NotifySettings, NotifyStatus } from '#shared/notify'

definePageMeta({ layout: 'settings' })

const { t } = useI18n()
const notice = useNoticeToast()

const bridge = import.meta.client ? window.quickplay?.notify : undefined

/** False until the native value has been read, so the first pass matches the server. */
const ready = ref(false)
/**
 * The saved switch.
 *
 * Starts on the product default and is corrected on mount: the prerendered HTML
 * cannot know what the listener saved, and binding straight to the native value
 * would make hydration compare two different selections.
 */
const enabled = ref(true)
const status = ref<NotifyStatus>({ supported: true, denied: false })

/** The OS refuses us: the switch cannot help until permission is granted. */
const blocked = computed(() => status.value.denied)
/** This host cannot post notifications at all, whatever the switch says. */
const unsupported = computed(() => !status.value.supported)

/** What the row says under the switch, in the order the causes matter. */
const hint = computed(() => {
  if (unsupported.value)
    return t('settings.notify.unsupported')
  if (blocked.value)
    return t('settings.notify.denied')
  return t('settings.notify.hint')
})

const hintWarning = computed(() => unsupported.value || blocked.value)

async function choose(next: boolean): Promise<void> {
  if (!bridge || enabled.value === next)
    return
  // Optimistic, then confirmed by the host's own reply: the stored value is the
  // authority, and a failure leaves the previous choice on screen.
  const previous = enabled.value
  enabled.value = next
  try {
    const saved: NotifySettings = await bridge.setEnabled(next)
    enabled.value = saved.enabled
    notice.success(saved.enabled
      ? t('settings.notice.notifyEnabled')
      : t('settings.notice.notifyDisabled'))
  }
  catch {
    enabled.value = previous
    notice.failure(t('settings.notice.notifyFailed'))
  }
}

const offState = bridge?.onState((incoming) => {
  enabled.value = incoming.settings.enabled
  status.value = incoming.status
  ready.value = true
})

onMounted(() => {
  if (!bridge) {
    ready.value = true
    return
  }
  // Both facts in one round trip: a page that painted the switch before knowing
  // the OS's verdict would show a working control over a silent app.
  void Promise.all([bridge.settings(), bridge.status()]).then(([saved, verdict]) => {
    enabled.value = saved.enabled
    status.value = verdict
    ready.value = true
  }).catch(() => {
    ready.value = true
  })
})

onScopeDispose(() => {
  offState?.()
})
</script>

<template>
  <SettingsPanel :title="t('settings.notify.title')">
    <SettingsSection>
      <button
        type="button"
        role="switch"
        class="qp-notify-row"
        :aria-checked="ready && enabled"
        :aria-label="t('settings.notify.enabled')"
        @click="choose(!enabled)"
      >
        <span class="qp-notify-copy">
          <span class="qp-notify-name">{{ t('settings.notify.enabled') }}</span>
          <span class="qp-notify-hint" :class="{ 'is-warning': hintWarning }">{{ hint }}</span>
        </span>
        <span
          class="qp-notify-switch"
          :data-on="ready && enabled"
          aria-hidden="true"
        >
          <span class="qp-notify-knob" />
        </span>
      </button>
    </SettingsSection>

    <SettingsSection class="qp-notify-section">
      <div class="qp-notify-preview-head">
        <span class="qp-notify-preview-title">{{ t('settings.notify.preview') }}</span>
      </div>
      <div class="qp-notify-preview" :class="{ 'is-quiet': !enabled || unsupported || blocked }">
        <span class="qp-notify-preview-mark">
          <UIcon name="i-lucide-music" class="size-4" aria-hidden="true" />
        </span>
        <span class="qp-notify-preview-copy">
          <span class="qp-notify-preview-title-line">{{ t('settings.notify.previewTitle') }}</span>
          <span class="qp-notify-preview-body">{{ t('settings.notify.previewBody') }}</span>
        </span>
      </div>
      <p class="qp-notify-note">
        {{ t('settings.notify.note') }}
      </p>
    </SettingsSection>
  </SettingsPanel>
</template>

<style scoped>
.qp-notify-row {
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

.qp-notify-row:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: -2px;
}

.qp-notify-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.qp-notify-name {
  font-size: 14.5px;
  font-weight: 600;
}

.qp-notify-hint {
  color: var(--ui-text-muted);
  font-size: 12.5px;
  line-height: 17px;
}

.qp-notify-hint.is-warning {
  color: var(--ui-warning);
}

/* A switch rather than a checkbox: the row is a single on/off, and the knob
   position is legible at a glance in a list of similar rows. */
.qp-notify-switch {
  position: relative;
  display: block;
  width: 40px;
  height: 24px;
  flex: none;
  border-radius: 999px;
  background: var(--ui-border-accented);
  transition: background-color 0.18s ease;
}

.qp-notify-switch[data-on='true'] {
  background: var(--ui-primary);
}

.qp-notify-knob {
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

.qp-notify-switch[data-on='true'] .qp-notify-knob {
  background: var(--ui-text-inverted);
  transform: translateX(16px);
}

.qp-notify-section {
  margin-top: 12px;
}

.qp-notify-preview-head {
  padding: 12px 20px 6px;
}

.qp-notify-preview-title {
  color: var(--ui-text-muted);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

/* A miniature of the banner itself, in the system's own shape: a rounded card
   with an icon and two lines. The point is to show what will appear, so the
   sample is drawn rather than described. */
.qp-notify-preview {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0 20px;
  padding: 12px 14px;
  border: 1px solid var(--ui-border);
  border-radius: 14px;
  background: var(--ui-bg-elevated);
  transition: background-color 0.18s ease;
}

.qp-notify-preview.is-quiet {
  background: var(--ui-bg-muted);
}

.qp-notify-preview-mark {
  display: grid;
  width: 30px;
  height: 30px;
  flex: none;
  place-items: center;
  border-radius: 8px;
  background: var(--ui-primary);
  color: var(--ui-text-inverted);
}

.qp-notify-preview.is-quiet .qp-notify-preview-mark {
  background: var(--ui-bg-accented);
  color: var(--ui-text-muted);
}

.qp-notify-preview-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.qp-notify-preview-title-line {
  color: var(--ui-text-highlighted);
  font-size: 13.5px;
  font-weight: 600;
}

.qp-notify-preview-body {
  color: var(--ui-text-muted);
  font-size: 12.5px;
}

.qp-notify-note {
  margin: 0;
  padding: 12px 20px 16px;
  color: var(--ui-text-muted);
  font-size: 12px;
  line-height: 17px;
}
</style>
