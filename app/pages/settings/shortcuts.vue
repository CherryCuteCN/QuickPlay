<script setup lang="ts">
import {
  acceleratorFromChord,
  acceleratorParts,
  conflictingShortcut,
  defaultShortcutMap,
  isReservedAccelerator,
  SHORTCUT_CATALOG,
  type ShortcutBinding,
  type ShortcutId,
  type ShortcutMap,
  type ShortcutState,
} from '#shared/shortcuts'

definePageMeta({ layout: 'settings' })

const { t } = useI18n()
// Deliberately not called `notice`: this page already uses that name for the
// per-row rejection message, which is a different thing from a toast.
const noticeToast = useNoticeToast()

type NoticeReason = 'conflict' | 'reserved' | 'taken' | 'invalid' | 'needsModifier'

interface Notice {
  id: ShortcutId
  reason: NoticeReason
  otherId?: ShortcutId
  accelerator?: string
}

const fallback: ShortcutBinding[] = SHORTCUT_CATALOG.map(item => ({
  id: item.id,
  accelerator: item.accelerator,
  registered: true,
  defaultAccelerator: item.accelerator,
}))

// Saved bindings live in the main process. The prerendered page can only
// know the defaults, so the first paint uses those and swaps in the real
// map after mount. That keeps server and client HTML the same.
const ready = ref(false)
const platform = ref('')
const stored = ref<ShortcutState | null>(null)
const recording = ref<ShortcutId | null>(null)
const notice = ref<Notice | null>(null)

let saving = false
let tail: Promise<void> = Promise.resolve()

const shown = computed(() => (ready.value && stored.value ? stored.value.bindings : fallback))
const variant = computed(() => (ready.value && platform.value === 'darwin' ? 'mac' : 'neutral'))
const customized = computed(() => shown.value.some(row => row.accelerator !== row.defaultAccelerator))

function run(task: () => Promise<void>): void {
  tail = tail.then(task).catch(() => {
    // The task writes its own row error.
  })
}

function actionName(id: ShortcutId): string {
  switch (id) {
    case 'openSettings':
      return t('settings.shortcuts.actions.openSettings')
    case 'openSearch':
      return t('settings.shortcuts.actions.openSearch')
    case 'openPlayer':
      return t('settings.shortcuts.actions.openPlayer')
    case 'openLyrics':
      return t('settings.shortcuts.actions.openLyrics')
    case 'openLibrary':
      return t('settings.shortcuts.actions.openLibrary')
    case 'cycleMode':
      return t('settings.shortcuts.actions.cycleMode')
    default: {
      const unknown: never = id
      return unknown
    }
  }
}

function formatKeys(accelerator: string): string {
  const parts = acceleratorParts(accelerator, variant.value)
  return variant.value === 'mac' ? parts.join('') : parts.join(' + ')
}

function chordParts(accelerator: string): string[] {
  return acceleratorParts(accelerator, variant.value)
}

function chordLabel(row: ShortcutBinding): string {
  const name = actionName(row.id)
  if (recording.value === row.id)
    return `${name}, ${t('settings.shortcuts.recording')}`
  if (!row.accelerator)
    return `${name}, ${t('settings.shortcuts.unset')}`
  return `${name}, ${formatKeys(row.accelerator)}`
}

function rowMessage(row: ShortcutBinding): string {
  const current = notice.value
  if (current?.id === row.id)
    return noticeMessage(current)
  if (ready.value && row.accelerator && !row.registered)
    return t('settings.shortcuts.unregistered')
  return ''
}

function noticeMessage(current: Notice): string {
  if (current.reason === 'needsModifier')
    return t('settings.shortcuts.reasons.needsModifier')
  if (current.reason === 'invalid')
    return t('settings.shortcuts.reasons.invalid')
  const keys = current.accelerator ? formatKeys(current.accelerator) : ''
  if (current.reason === 'conflict' && current.otherId)
    return t('settings.shortcuts.conflict', { keys, name: actionName(current.otherId) })
  if (current.reason === 'reserved')
    return t('settings.shortcuts.reasons.reserved', { keys })
  return t('settings.shortcuts.reasons.taken', { keys })
}

function currentMap(): ShortcutMap {
  const map = defaultShortcutMap()
  for (const row of shown.value)
    map[row.id] = row.accelerator
  return map
}

function endListen(): void {
  recording.value = null
  window.removeEventListener('keydown', onKey, true)
}

async function releaseSuspended(): Promise<void> {
  await window.quickplay?.shortcuts.suspend(false)
}

function onBlur(): void {
  if (saving || !recording.value)
    return
  notice.value = null
  endListen()
  run(() => releaseSuspended())
}

function isBareEscape(event: KeyboardEvent): boolean {
  return event.code === 'Escape' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey
}

function isBareClear(event: KeyboardEvent): boolean {
  return (event.code === 'Backspace' || event.code === 'Delete')
    && !event.metaKey
    && !event.ctrlKey
    && !event.altKey
}

function reject(id: ShortcutId, reason: NoticeReason, accelerator?: string, otherId?: ShortcutId): void {
  notice.value = { id, reason, accelerator, otherId }
  endListen()
  run(() => releaseSuspended())
}

async function commit(id: ShortcutId, accelerator: string | null): Promise<void> {
  saving = true
  const api = window.quickplay?.shortcuts
  if (!api) {
    saving = false
    return
  }
  try {
    const result = await api.set(id, accelerator)
    if (result.ok) {
      stored.value = result.state
      notice.value = null
      noticeToast.success(t(accelerator ? 'settings.notice.shortcutSaved' : 'settings.notice.shortcutUnset'), {
        description: accelerator ? formatKeys(accelerator) : actionName(id),
      })
    }
    else {
      // A known rejection has its own explanation on the row itself, right where
      // the listener is looking; repeating it in a toast would say it twice.
      notice.value = {
        id,
        reason: result.reason,
        otherId: result.reason === 'conflict' ? result.otherId : undefined,
        accelerator: accelerator ?? undefined,
      }
    }
  }
  catch {
    notice.value = { id, reason: 'invalid', accelerator: accelerator ?? undefined }
    noticeToast.failure(t('settings.notice.shortcutFailed'), { description: actionName(id) })
  }
  finally {
    await api.suspend(false)
    saving = false
  }
}

function onKey(event: KeyboardEvent): void {
  const id = recording.value
  if (!id)
    return
  event.preventDefault()
  event.stopPropagation()
  if (event.repeat || event.isComposing)
    return
  if (isBareEscape(event)) {
    notice.value = null
    endListen()
    run(() => releaseSuspended())
    return
  }
  if (isBareClear(event)) {
    endListen()
    run(() => commit(id, null))
    return
  }
  const host = platform.value || 'win32'
  const attempt = acceleratorFromChord({
    code: event.code,
    meta: event.metaKey,
    ctrl: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
  }, host)
  if (!attempt.ok) {
    if (attempt.reason === 'ignore') {
      if (notice.value?.reason === 'needsModifier')
        notice.value = null
      return
    }
    notice.value = { id, reason: attempt.reason === 'modifier' ? 'needsModifier' : 'invalid' }
    return
  }
  if (isReservedAccelerator(attempt.accelerator, host)) {
    reject(id, 'reserved', attempt.accelerator)
    return
  }
  const other = conflictingShortcut(currentMap(), id, attempt.accelerator, host)
  if (other) {
    reject(id, 'conflict', attempt.accelerator, other)
    return
  }
  endListen()
  run(() => commit(id, attempt.accelerator))
}

function startRecording(id: ShortcutId): void {
  const api = window.quickplay?.shortcuts
  if (!ready.value || !api || saving)
    return
  if (recording.value === id) {
    notice.value = null
    endListen()
    run(() => releaseSuspended())
    return
  }
  notice.value = null
  endListen()
  recording.value = id
  window.addEventListener('keydown', onKey, true)
  run(() => api.suspend(true))
}

function restore(id?: ShortcutId): void {
  const api = window.quickplay?.shortcuts
  if (!ready.value || !api || saving || !customized.value)
    return
  endListen()
  run(async () => {
    saving = true
    try {
      stored.value = await api.reset(id)
      notice.value = null
      noticeToast.success(t('settings.notice.shortcutReset'))
    }
    catch {
      // Keep the bindings already on screen.
      noticeToast.failure(t('settings.notice.shortcutFailed'))
    }
    finally {
      await api.suspend(false)
      saving = false
    }
  })
}

onMounted(() => {
  platform.value = window.quickplay?.platform ?? ''
  window.addEventListener('blur', onBlur)
  run(async () => {
    const api = window.quickplay?.shortcuts
    if (!api) {
      ready.value = true
      return
    }
    try {
      stored.value = await api.list()
    }
    catch {
      // Defaults stay on screen.
    }
    ready.value = true
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('blur', onBlur)
  if (!recording.value)
    return
  endListen()
  void window.quickplay?.shortcuts.suspend(false)
})
</script>

<template>
  <SettingsPanel :title="t('settings.shortcuts.title')">
    <SettingsSection>
      <div v-for="row in shown" :key="row.id" class="qp-shortcut">
        <div class="qp-shortcut-copy">
          <span class="qp-shortcut-name">{{ actionName(row.id) }}</span>
          <p v-if="rowMessage(row)" class="qp-shortcut-error" role="alert">
            {{ rowMessage(row) }}
          </p>
        </div>
        <div class="qp-shortcut-actions">
          <button
            v-if="ready && row.accelerator !== row.defaultAccelerator"
            type="button"
            class="qp-shortcut-revert"
            :aria-label="t('settings.shortcuts.resetOne', { name: actionName(row.id) })"
            @click="restore(row.id)"
          >
            {{ t('settings.shortcuts.reset') }}
          </button>
          <button
            type="button"
            class="qp-chord"
            :data-recording="recording === row.id ? 'true' : undefined"
            :data-empty="!row.accelerator && recording !== row.id ? 'true' : undefined"
            :aria-label="chordLabel(row)"
            @click="startRecording(row.id)"
          >
            <template v-if="recording === row.id">
              {{ t('settings.shortcuts.recording') }}
            </template>
            <template v-else-if="row.accelerator">
              <kbd v-for="(part, index) in chordParts(row.accelerator)" :key="`${row.id}-${index}`" class="qp-kbd">{{ part }}</kbd>
            </template>
            <template v-else>
              {{ t('settings.shortcuts.unset') }}
            </template>
          </button>
        </div>
      </div>
    </SettingsSection>

    <div class="qp-shortcut-footer">
      <button type="button" class="qp-shortcut-reset" :disabled="!customized" @click="restore()">
        {{ t('settings.shortcuts.resetAll') }}
      </button>
    </div>
  </SettingsPanel>
</template>

<style scoped>
.qp-shortcut {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--ui-border);
}

.qp-shortcut:last-child {
  border-bottom: 0;
}

.qp-shortcut-copy {
  min-width: 0;
  flex: 1;
}

.qp-shortcut-name {
  color: var(--ui-text);
  font-size: 15px;
}

.qp-shortcut-error {
  margin: 4px 0 0;
  color: #e11d48;
  font-size: 12px;
  line-height: 1.4;
}

.dark .qp-shortcut-error {
  color: #fb7185;
}

.qp-shortcut-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
}

.qp-shortcut-revert,
.qp-chord,
.qp-shortcut-reset {
  border: 0;
  font: inherit;
  cursor: pointer;
}

.qp-shortcut-revert {
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-muted);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.qp-shortcut-revert:hover {
  background: var(--ui-bg-elevated);
  color: var(--ui-text);
}

.qp-chord {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  min-width: 9.5rem;
  height: 36px;
  padding: 0 4px;
  border-radius: 10px;
  background: transparent;
  color: var(--ui-text-highlighted);
  user-select: none;
}

.qp-chord[data-empty='true'] {
  color: var(--ui-text-dimmed);
}

.qp-chord[data-recording='true'] {
  padding: 0 12px;
  background: var(--ui-bg-elevated);
  box-shadow: inset 0 0 0 1.5px var(--ui-primary);
}

.qp-kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 24px;
  padding: 0 6px;
  border: 1px solid rgb(15 15 25 / 12%);
  border-radius: 7px;
  background: rgb(255 255 255 / 72%);
  box-shadow: 0 1px 0 rgb(15 15 25 / 8%);
  color: var(--ui-text-highlighted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
}

.dark .qp-kbd {
  border-color: rgb(255 255 255 / 16%);
  background: rgb(255 255 255 / 8%);
  box-shadow: 0 1px 0 rgb(0 0 0 / 28%);
}

.qp-shortcut-footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

.qp-shortcut-reset {
  height: 32px;
  padding: 0 14px;
  border: 1px solid var(--ui-border);
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text);
  font-size: 13px;
  font-weight: 600;
}

.qp-shortcut-reset:hover:not(:disabled) {
  background: var(--ui-bg-elevated);
}

.qp-shortcut-reset:disabled {
  opacity: 0.4;
  cursor: default;
}

.qp-shortcut-revert:focus-visible,
.qp-chord:focus-visible,
.qp-shortcut-reset:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}
</style>
