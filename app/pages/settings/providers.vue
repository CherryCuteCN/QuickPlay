<script setup lang="ts">
import { providers } from '@quickplay/providers'
import { subscriptionLines, type SubscriptionSummary } from '~/utils/subscription'

definePageMeta({ layout: 'settings' })

const { t, locale } = useI18n()
const notice = useNoticeToast()

type Phase = 'idle' | 'loading' | 'waiting' | 'scanned' | 'done' | 'expired' | 'refused' | 'error' | 'unavailable'

const ready = ref(false)
const open = ref(false)
const revoking = ref(false)
const confirmRevoke = ref(false)
const qrUrl = ref('')
const phase = ref<Phase>('idle')
// Local state only; the real status arrives from the desktop bridge below.
// Typed as the loose summary shape because a main process built before the
// subscription facts existed sends neither `expiresAt` nor `autoRenew`.
const status = ref<SubscriptionSummary & { signedIn: boolean, nickname: string | null }>({
  signedIn: false,
  nickname: null,
  membership: 'free',
  expiresAt: null,
  autoRenew: null,
  renewPeriod: null,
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

/**
 * The plan's end date, and one sentence about the renewal beside it.
 *
 * Split from `renewal` because the two answer different questions: "how long is
 * this good for" and "will it charge me again". The renewal sentence is one
 * clause, not a list of facts.
 */
const expiryLine = computed(() => {
  const { expiry } = subscriptionLines(status.value)
  if (!expiry)
    return ''
  const date = new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium' }).format(expiry.at)
  return t(expiry.expired ? 'settings.providers.qqmusic.expiredOn' : 'settings.providers.qqmusic.expiresOn', { date })
})

const renewal = computed(() => subscriptionLines(status.value).renewal)

/**
 * The renewal as one sentence: `自动续费（连续包季）`.
 *
 * The billing cycle is part of the sentence rather than a separate fact, because
 * "连续包月" on a quarterly contract would understate the next charge threefold.
 * Which app charges it is deliberately absent: QQ Music does not disclose that,
 * and the row stops where the data does.
 */
const renewalText = computed(() => {
  const value = renewal.value
  if (!value)
    return ''
  if (!value.enabled)
    return t('settings.providers.qqmusic.renewOff')
  switch (value.period) {
    case 'month':
      return t('settings.providers.qqmusic.renewOn')
    case 'quarter':
      return t('settings.providers.qqmusic.renewOnQuarter')
    case 'year':
      return t('settings.providers.qqmusic.renewOnYear')
    default:
      // No period reported: say it renews, without inventing a billing cycle.
      return t('settings.providers.qqmusic.renewUnknownPeriod')
  }
})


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
      // Forced, because the cached answer still describes whoever was signed in
      // before this login.
      const api = window.quickplay?.providers.qqmusic
      status.value = api
        ? await api.refreshStatus()
        : { signedIn: true, nickname: result.nickname, membership: 'free', expiresAt: null, autoRenew: null, renewPeriod: null }
      notice.success(t('settings.notice.signedIn'), { description: result.nickname ?? undefined })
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
    status.value = { signedIn: false, nickname: null, membership: 'free', expiresAt: null, autoRenew: null, renewPeriod: null }
    confirmRevoke.value = false
    notice.success(t('settings.notice.revoked'))
  }
  catch {
    // The row still shows the old account, which is the truth: nothing changed.
    notice.failure(t('settings.notice.revokeFailed'))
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

/**
 * Re-reads the account, keeping the previous row on screen while it runs.
 *
 * The status call is two upstream requests, so a failure must not blank out a
 * perfectly good row — the last known answer stays until a new one arrives.
 *
 * Always forced, because both callers mean "ask upstream now": entering the page
 * (which is how leaving and returning refreshes it) and pressing the button. The
 * client's ten-minute cache exists for playback, where the plan is read per
 * track; a settings row that silently redrew a ten-minute-old answer would make
 * both of those gestures feel broken.
 *
 * There is no timer on purpose. This is a settings pane, not a dashboard, and a
 * plan changes at most once a day.
 */
async function refreshStatus(): Promise<boolean> {
  const api = window.quickplay?.providers.qqmusic
  if (!api)
    return false
  try {
    status.value = await api.refreshStatus()
    return true
  }
  catch {
    // A refresh that fails only costs freshness; the row keeps its last values.
    return false
  }
}

onMounted(async () => {
  try {
    const api = window.quickplay?.providers.qqmusic
    if (!api)
      return
    // Paint the last answer first, so the row is never blank while the network
    // round trip runs.
    const cached = await api.cachedStatus()
    if (cached)
      status.value = cached
    await refreshStatus()
  }
  finally {
    ready.value = true
  }
})

/** True while a manual refresh is in flight, so the button shows it and cannot double-fire. */
const refreshing = ref(false)

/**
 * One full turn of the refresh icon.
 *
 * The button stays in its spinning state for a whole number of these, because
 * removing the animation mid-turn snaps the glyph back to its starting angle —
 * a visible jerk exactly when the button becomes clickable again. Ending on a
 * revolution boundary means the icon is always at 0°, so it simply stops.
 *
 * It also sets a floor on how long the feedback lasts: a fast upstream answer
 * would otherwise complete the whole interaction in under a frame, reading as
 * nothing having happened.
 */
const REFRESH_SPIN_MS = 700

async function refreshNow() {
  if (refreshing.value)
    return
  refreshing.value = true
  const startedAt = Date.now()
  let ok = false
  try {
    ok = await refreshStatus()
  }
  finally {
    const elapsed = Date.now() - startedAt
    const turns = Math.max(1, Math.ceil(elapsed / REFRESH_SPIN_MS))
    const settle = turns * REFRESH_SPIN_MS - elapsed
    if (settle > 0)
      await delay(settle)
    refreshing.value = false
    // Report only the press, not the page-open lookup: the row already refreshes
    // itself whenever the page is entered, and a toast for that would land
    // unasked on a page the listener has not touched yet.
    if (ok)
      notice.success(t('settings.notice.refreshed'))
    else
      notice.failure(t('settings.notice.refreshFailed'))
  }
}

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
            <!-- When the plan ends and whether it renews by itself: the other
                 half of "am I still subscribed", and the reason a plan can
                 vanish without the listener having cancelled anything. -->
            <span v-if="expiryLine" class="qp-provider-meta qp-provider-note">
              <UIcon name="i-lucide-calendar-clock" class="size-3.5" aria-hidden="true" />
              <span class="qp-provider-meta-text">{{ expiryLine }}</span>
            </span>
            <span v-if="renewalText" class="qp-provider-meta qp-provider-note">
              <UIcon name="i-lucide-repeat" class="size-3.5" aria-hidden="true" />
              <span class="qp-provider-meta-text">{{ renewalText }}</span>
            </span>
          </span>
          <span v-if="signedIn" ref="revokeEl" class="qp-qq-actions">
            <!-- A listener who just renewed upstream should not have to wait for
                 the timer, or reload the window, to see the new date. -->
            <button
              type="button"
              class="qp-qq-refresh-status"
              :class="{ 'is-busy': refreshing }"
              :disabled="!ready || refreshing"
              :title="t('settings.providers.qqmusic.refreshStatus')"
              :aria-label="t('settings.providers.qqmusic.refreshStatus')"
              :aria-busy="refreshing"
              @click="refreshNow"
            >
              <UIcon
                name="i-lucide-refresh-cw"
                class="qp-qq-refresh-icon size-3.5"
                :class="{ 'is-spinning': refreshing }"
                aria-hidden="true"
              />
            </button>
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

/* The end date and renewal line sit below the account name, slightly quieter
   than it: it is reference information, not the reason to look at the row. */
.qp-provider-note {
  font-size: 12px;
  opacity: 0.85;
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
  color: var(--ui-text);  font: inherit;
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
.qp-qq-refresh:focus-visible,
.qp-qq-refresh-status:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}

/* A quiet icon button: refreshing is a small "is this still true" action, not a
   primary one, so it sits beside the revoke button without competing with it. */
.qp-qq-refresh-status {
  display: grid;
  width: 32px;
  height: 32px;
  flex: none;
  padding: 0;
  place-items: center;
  border: 1px solid var(--ui-border);
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
  /* The press and the hover tint animate so the button feels like a button; the
     icon's own rotation is handled separately on `.qp-qq-refresh-icon`. */
  transition:
    background-color 140ms ease,
    color 140ms ease,
    border-color 140ms ease;
}

.qp-qq-refresh-status:hover:not(:disabled) {
  background: var(--ui-bg-elevated);
  color: var(--ui-text);
}

/* While a refresh runs the button is disabled to block a second click, but the
   spinner is the *feedback* — dimming it with the normal disabled rule makes a
   working button read as an unavailable one. So only a press that is refused
   for another reason (not ready yet) fades the control. */
.qp-qq-refresh-status:disabled {
  cursor: default;
}

.qp-qq-refresh-status:disabled:not(.is-busy) {
  opacity: 0.45;
}

/* A faint primary ring confirms the click registered even before the request
   goes out, and on a cache hit it is what the listener actually sees. */
.qp-qq-refresh-status.is-busy {
  border-color: var(--ui-primary);
  color: var(--ui-text);
}

.qp-qq-refresh-icon {
  /* Explicit origin and start angle: on removal the icon sits at 0°, so the
     spin ends without a snap instead of unwinding from a random angle. */
  transform: rotate(0deg);
  transform-origin: 50% 50%;
}

.qp-qq-refresh-icon.is-spinning {
  animation: qp-qq-refresh-spin 700ms linear infinite;
}

@keyframes qp-qq-refresh-spin {
  to {
    transform: rotate(360deg);
  }
}

/* Reduced motion still needs to say "working". A slow opacity breathe reads as
   activity without spinning, which is the part motion-sensitive listeners opt
   out of. */
@media (prefers-reduced-motion: reduce) {
  .qp-qq-refresh-icon.is-spinning {
    animation: qp-qq-refresh-breathe 1.2s ease-in-out infinite;
  }
}

@keyframes qp-qq-refresh-breathe {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.4;
  }
}

.qp-qq-actions {
  display: flex;
  align-items: center;
  gap: 6px;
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
