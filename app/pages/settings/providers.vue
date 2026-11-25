<script setup lang="ts">
import { providers, type Membership } from '@quickplay/providers'

definePageMeta({ layout: 'settings' })

const { t } = useI18n()

type Phase = 'idle' | 'loading' | 'waiting' | 'scanned' | 'done' | 'expired' | 'refused' | 'error' | 'unavailable'

const ready = ref(false)
const open = ref(false)
const revoking = ref(false)
const confirmRevoke = ref(false)
const qrUrl = ref('')
const phase = ref<Phase>('idle')
const status = ref<{ signedIn: boolean, nickname: string | null, membership: Membership }>({
  signedIn: false,
  nickname: null,
  membership: 'free',
})
const dialogEl = ref<HTMLElement | null>(null)
const revokeEl = ref<HTMLElement | HTMLElement[] | null>(null)

let token = 0

const signedIn = computed(() => status.value.signedIn)
const accountName = computed(() => {
  if (signedIn.value && status.value.nickname)
    return status.value.nickname
  return t('settings.providers.qqmusic.name')
})
const accountMeta = computed(() => {
  if (!signedIn.value)
    return t('settings.providers.qqmusic.summary')
  // The plan is part of the account line, not a separate row: it is the reason
  // some quality tiers stay locked, and it belongs where the account is named.
  if (status.value.membership !== 'free')
    return `${status.value.nickname ?? t('settings.providers.qqmusic.signedIn')} · ${t(`settings.quality.plans.${status.value.membership}`)}`
  if (status.value.nickname)
    return `${status.value.nickname} · ${t('settings.quality.plans.free')}`
  return t('settings.providers.qqmusic.signedIn')
})
const canRefresh = computed(() => phase.value === 'expired' || phase.value === 'refused' || phase.value === 'error')
const phaseText = computed(() => {
  switch (phase.value) {
    case 'loading':
      return t('settings.providers.qqmusic.loading')
    case 'scanned':
      return t('settings.providers.qqmusic.scanned')
    case 'expired':
      return t('settings.providers.qqmusic.expired')
    case 'refused':
      return t('settings.providers.qqmusic.refused')
    case 'error':
      return t('settings.providers.qqmusic.error')
    case 'unavailable':
      return t('settings.providers.qqmusic.unavailable')
    default:
      return t('settings.providers.qqmusic.waiting')
  }
})

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function follow(current: number) {
  const api = window.quickplay?.providers.qqmusic
  if (!api)
    return
  while (current === token) {
    let result: Awaited<ReturnType<typeof api.poll>>
    try {
      result = await api.poll()
    }
    catch {
      if (current !== token)
        return
      phase.value = 'error'
      return
    }
    if (current !== token)
      return
    phase.value = result.event
    if (result.event === 'done') {
      token += 1
      open.value = false
      qrUrl.value = ''
      phase.value = 'idle'
      // Re-read the whole status rather than assuming `free`: the account that
      // just signed in may well hold a plan, and the quality page depends on it.
      const api = window.quickplay?.providers.qqmusic
      status.value = api
        ? await api.status()
        : { signedIn: true, nickname: result.nickname, membership: 'free' }
      return
    }
    if (result.event === 'expired' || result.event === 'refused')
      return
    await delay(1500)
  }
}

async function begin() {
  const current = ++token
  phase.value = 'loading'
  qrUrl.value = ''
  const api = window.quickplay?.providers.qqmusic
  if (!api) {
    phase.value = 'unavailable'
    return
  }
  try {
    const qr = await api.start()
    if (current !== token)
      return
    qrUrl.value = `data:${qr.mimeType};base64,${qr.imageBase64}`
    phase.value = 'waiting'
    void follow(current)
  }
  catch {
    if (current !== token)
      return
    phase.value = 'error'
  }
}

function onLogin() {
  confirmRevoke.value = false
  open.value = true
  void begin()
}

async function closeDialog() {
  token += 1
  open.value = false
  qrUrl.value = ''
  phase.value = 'idle'
  await window.quickplay?.providers.qqmusic.cancel()
}

async function revoke() {
  const api = window.quickplay?.providers.qqmusic
  if (!api || revoking.value)
    return
  revoking.value = true
  try {
    await api.revoke()
    status.value = { signedIn: false, nickname: null, membership: 'free' }
    confirmRevoke.value = false
  }
  finally {
    revoking.value = false
  }
}

function revokeRoot(): HTMLElement | null {
  const value = revokeEl.value
  if (value instanceof HTMLElement)
    return value
  if (Array.isArray(value))
    return value.find((item): item is HTMLElement => item instanceof HTMLElement) ?? null
  return null
}

function onPointerDown(event: PointerEvent) {
  const target = event.target
  if (target instanceof Node && revokeRoot()?.contains(target))
    return
  confirmRevoke.value = false
}

function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !open.value)
    return
  event.preventDefault()
  void closeDialog()
}

watch(open, (value) => {
  if (!import.meta.client)
    return
  if (value) {
    window.addEventListener('keydown', onKey)
    void nextTick(() => dialogEl.value?.focus())
  }
  else {
    window.removeEventListener('keydown', onKey)
  }
})

watch(confirmRevoke, (value) => {
  if (!import.meta.client)
    return
  if (value) {
    document.addEventListener('pointerdown', onPointerDown, true)
    void nextTick(() => revokeRoot()?.querySelector('button')?.focus())
  }
  else {
    document.removeEventListener('pointerdown', onPointerDown, true)
  }
})

onMounted(async () => {
  try {
    const api = window.quickplay?.providers.qqmusic
    if (api)
      status.value = await api.status()
  }
  finally {
    ready.value = true
  }
})

onBeforeUnmount(() => {
  token += 1
  if (!import.meta.client)
    return
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('pointerdown', onPointerDown, true)
  if (open.value)
    void window.quickplay?.providers.qqmusic.cancel()
})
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
        class="qp-provider"
      >
        <template v-if="provider.id === 'qqmusic'">
          <span class="qp-qq-badge">
            <QQIcon />
          </span>
          <span class="qp-provider-copy">
            <span class="qp-provider-name">
              {{ accountName }}
              <span
                v-if="signedIn && status.membership !== 'free'"
                class="qp-provider-plan"
                :data-plan="status.membership"
              >
                <UIcon name="i-lucide-crown" class="size-3" aria-hidden="true" />
                {{ t(`settings.quality.plans.${status.membership}`) }}
              </span>
            </span>
            <span class="qp-provider-meta">
              <UIcon
                v-if="signedIn"
                name="i-lucide-check"
                class="qp-qq-check size-3.5"
                aria-hidden="true"
              />
              <span class="qp-provider-meta-text">{{ accountMeta }}</span>
            </span>
          </span>
          <span v-if="signedIn" ref="revokeEl" class="qp-qq-actions">
            <button
              v-if="!confirmRevoke"
              type="button"
              class="qp-qq-revoke"
              :disabled="!ready"
              @click="confirmRevoke = true"
            >
              {{ t('settings.providers.qqmusic.revoke') }}
            </button>
            <button
              v-else
              type="button"
              class="qp-qq-revoke is-confirm"
              :disabled="!ready || revoking"
              @click="revoke"
            >
              {{ t('settings.providers.qqmusic.revokeConfirm') }}
            </button>
          </span>
          <button
            v-else
            type="button"
            class="qp-qq-login"
            :disabled="!ready || open"
            @click="onLogin"
          >
            <span class="qp-qq-glyph">
              <QQIcon />
            </span>
            {{ t('settings.providers.qqmusic.login') }}
          </button>
        </template>

        <span v-else class="qp-provider-copy">
          <span class="qp-provider-name">{{ provider.name }}</span>
          <span v-if="provider.description" class="qp-provider-meta">
            <span class="qp-provider-meta-text">{{ provider.description }}</span>
          </span>
        </span>
      </div>
    </SettingsSection>

    <Teleport to="body">
      <div
        v-if="open"
        class="qp-qq-layer"
        @click.self="closeDialog"
      >
        <div
          ref="dialogEl"
          class="qp-qq-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qp-qq-login-title"
          tabindex="-1"
        >
          <header class="qp-qq-head">
            <span class="qp-qq-badge">
              <QQIcon />
            </span>
            <h2 id="qp-qq-login-title">
              {{ t('settings.providers.qqmusic.dialogTitle') }}
            </h2>
            <button type="button" class="qp-qq-close" @click="closeDialog">
              {{ t('settings.providers.qqmusic.close') }}
            </button>
          </header>
          <p class="qp-qq-hint">
            {{ t('settings.providers.qqmusic.dialogHint') }}
          </p>
          <div class="qp-qq-plate" :data-state="phase">
            <img
              v-if="qrUrl"
              :src="qrUrl"
              :alt="t('settings.providers.qqmusic.qrAlt')"
              width="188"
              height="188"
            >
            <span v-else class="qp-qq-pending" aria-hidden="true" />
          </div>
          <p class="qp-qq-phase" aria-live="polite">
            {{ phaseText }}
          </p>
          <button
            v-if="canRefresh"
            type="button"
            class="qp-qq-refresh"
            @click="begin"
          >
            {{ t('settings.providers.qqmusic.refresh') }}
          </button>
        </div>
      </div>
    </Teleport>
  </SettingsPanel>
</template>

<style scoped>
.qp-provider {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--ui-border);
}

.qp-provider:last-child {
  border-bottom: 0;
}

.qp-provider-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.qp-provider-name {
  color: var(--ui-text-highlighted);
  font-size: 15px;
  font-weight: 600;
}

/* The plan rides on the account name: it is the reason a quality tier stays
   locked, so it belongs where the account is named rather than in a separate
   row a listener would have to go looking for. */
.qp-provider-plan {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-inline-start: 6px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 16px;
  vertical-align: 1px;
}

.qp-provider-plan[data-plan='vip'] {
  background: rgb(176 122 32 / 16%);
  color: rgb(140 90 12);
}

.qp-provider-plan[data-plan='svip'] {
  background: rgb(120 80 200 / 16%);
  color: rgb(94 56 168);
}

.dark .qp-provider-plan[data-plan='vip'] {
  background: rgb(244 196 108 / 16%);
  color: rgb(244 208 140);
}

.dark .qp-provider-plan[data-plan='svip'] {
  background: rgb(186 156 255 / 18%);
  color: rgb(198 176 255);
}

.qp-provider-meta {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  color: var(--ui-text-muted);
  font-size: 13px;
}

.qp-provider-meta-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.qp-qq-check {
  flex: none;
  color: var(--ui-primary);
}

.qp-qq-badge {
  display: grid;
  width: 36px;
  height: 36px;
  flex: none;
  place-items: center;
}

.qp-qq-badge svg {
  display: block;
  width: 36px;
  height: 36px;
}

.qp-qq-glyph {
  display: grid;
  width: 18px;
  height: 18px;
}

.qp-qq-glyph svg {
  display: block;
  width: 18px;
  height: 18px;
}

.qp-qq-login,
.qp-qq-refresh {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 14px 0 10px;
  border: 0;
  border-radius: 999px;
  background: #0eae72;
  color: #fff;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.qp-qq-login:hover:not(:disabled),
.qp-qq-refresh:hover {
  background: #0c9a64;
}

.qp-qq-login:disabled,
.qp-qq-revoke:disabled {
  opacity: 0.45;
  cursor: default;
}

.qp-qq-revoke {
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ui-border);
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.qp-qq-revoke:hover:not(:disabled) {
  background: var(--ui-bg-elevated);
}

.qp-qq-revoke.is-confirm {
  border-color: rgb(225 29 72 / 45%);
  color: #e11d48;
}

.dark .qp-qq-revoke.is-confirm {
  color: #fb7185;
}

.qp-qq-login:focus-visible,
.qp-qq-revoke:focus-visible,
.qp-qq-close:focus-visible,
.qp-qq-refresh:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}

.qp-qq-layer {
  position: fixed;
  z-index: 40;
  display: grid;
  padding: 24px;
  inset: 0;
  place-items: center;
  background: rgb(9 9 11 / 28%);
  -webkit-app-region: no-drag;
  app-region: no-drag;
}

.dark .qp-qq-layer {
  background: rgb(0 0 0 / 45%);
}

.qp-qq-dialog {
  width: min(360px, 100%);
  padding: 22px 22px 20px;
  border: 1px solid rgb(15 15 25 / 10%);
  border-radius: 20px;
  background: rgb(255 255 255 / 92%);
  box-shadow: 0 24px 60px rgb(0 0 0 / 18%);
  outline: none;
  -webkit-app-region: no-drag;
  app-region: no-drag;
}

.dark .qp-qq-dialog {
  border-color: rgb(255 255 255 / 14%);
  background: rgb(22 24 32 / 94%);
  box-shadow: 0 24px 60px rgb(0 0 0 / 40%);
}

.qp-qq-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.qp-qq-head h2 {
  flex: 1;
  margin: 0;
  color: var(--ui-text-highlighted);
  font-size: 17px;
  font-weight: 700;
}

.qp-qq-close {
  padding: 4px 2px;
  border: 0;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.qp-qq-hint {
  margin: 10px 0 16px;
  color: var(--ui-text-muted);
  font-size: 13px;
}

.qp-qq-plate {
  display: grid;
  width: 220px;
  height: 220px;
  margin: 0 auto;
  place-items: center;
  border-radius: 16px;
  background: #fff;
  color: #71717a;
  font-size: 13px;
}

.qp-qq-plate img {
  width: 188px;
  height: 188px;
}

.qp-qq-pending {
  width: 28px;
  height: 28px;
  border: 2px solid rgb(14 174 114 / 25%);
  border-top-color: #0eae72;
  border-radius: 50%;
  animation: qp-qq-spin 0.8s linear infinite;
}

@keyframes qp-qq-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .qp-qq-pending {
    animation: none;
  }
}

.qp-qq-plate[data-state='expired'],
.qp-qq-plate[data-state='refused'],
.qp-qq-plate[data-state='error'] {
  opacity: 0.4;
}

.qp-qq-phase {
  min-height: 22px;
  margin: 14px 0 0;
  color: var(--ui-text);
  font-size: 14px;
  text-align: center;
}

.qp-qq-refresh {
  display: flex;
  margin: 14px auto 0;
  padding: 0 16px;
}
</style>
