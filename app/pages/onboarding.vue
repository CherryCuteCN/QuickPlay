<script setup lang="ts">
import { audioQualities, type QualityRequest } from '@quickplay/providers'
import { DEFAULT_NOTIFY_SETTINGS } from '../../shared/notify'
import { isSupportedLocale, LANGUAGE_OPTIONS, LOCALE_COOKIE_KEY, rememberLocaleChoice, systemDisplayLocale, type LocaleCode } from '~/utils/i18n'
import { motionReduced } from '~/utils/motion'
import { qualityPreference } from '~/utils/quality-preference'
import { DEFAULT_THEME_PREFERENCE, THEME_OPTIONS, type ThemePreference } from '~/utils/theme'

definePageMeta({ layout: false })

const { t, locale, setLocale } = useI18n()
const colorMode = useColorMode()
const stages = ['language', 'theme', 'providers', 'shortcuts', 'playback'] as const
const qualities: QualityRequest[] = ['auto', ...[...audioQualities].reverse()]
const qualityItems = computed(() => qualities.map(value => ({
  value,
  label: t(`settings.quality.levels.${value}`),
})))
const platform = ref<'mac' | 'win' | 'other'>()
const step = ref(0)
const stage = computed(() => stages[step.value]!)
const revealed = ref(false)
const ready = ref(false)
const busy = ref(false)
const failed = ref(false)
const complete = ref(false)
const systemLocale = ref<LocaleCode>()
const quality = ref<QualityRequest>('auto')
const notify = ref(DEFAULT_NOTIFY_SETTINGS.enabled)
const heading = ref<HTMLElement | null>(null)
const completionCard = useTemplateRef<HTMLElement>('completionCard')
const completionHeading = useTemplateRef<HTMLElement>('completionHeading')
const shortcutEditor = useTemplateRef('shortcutEditor')
const navigationBusy = computed(() => busy.value || shortcutEditor.value?.saving === true)
const theme = computed(() => ready.value ? colorMode.preference : DEFAULT_THEME_PREFERENCE)
let mounted = false
let switching = false
let completionAnimation: Animation | undefined

useHead({
  title: () => t('onboarding.title'),
  htmlAttrs: { class: 'qp-glass' },
})

function changeStep(direction: -1 | 1) {
  const next = step.value + direction
  if (navigationBusy.value || switching || !stages[next])
    return
  if (stage.value === 'language')
    rememberLocaleChoice(locale.value)
  if (stage.value === 'shortcuts')
    shortcutEditor.value?.cancelRecording()
  switching = true
  step.value = next
  failed.value = false
}

function startStepTransition(element: Element) {
  if (element instanceof HTMLElement)
    element.inert = true
}

function finishStepTransition(element: Element) {
  switching = false
  if (element instanceof HTMLElement)
    element.inert = false
  if (element.contains(heading.value))
    heading.value?.focus({ preventScroll: true })
}

function enterWhenVisible() {
  if (document.hidden || revealed.value)
    return
  revealed.value = true
  heading.value?.focus({ preventScroll: true })
  document.removeEventListener('visibilitychange', enterWhenVisible)
}

async function chooseLanguage(code: LocaleCode) {
  if (busy.value)
    return
  busy.value = true
  failed.value = false
  try {
    await setLocale(code)
    rememberLocaleChoice(code)
  }
  catch {
    failed.value = true
  }
  finally {
    busy.value = false
  }
}

function chooseTheme(value: ThemePreference) {
  colorMode.preference = value
  window.quickplay.setWindowChrome(value)
}

async function finish() {
  if (busy.value || switching)
    return
  busy.value = true
  failed.value = false
  try {
    qualityPreference().set(quality.value)
    await window.quickplay.notify.setEnabled(notify.value)
    complete.value = true
    await nextTick()
    if (!mounted)
      return

    completionHeading.value?.focus({ preventScroll: true })
    const reduced = motionReduced()
    completionAnimation = completionCard.value?.animate(
      reduced
        ? [{ opacity: 1 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: 'translateY(12px)', easing: 'ease-out' },
            { opacity: 1, transform: 'translateY(0)', offset: 0.17 },
            { opacity: 1, transform: 'translateY(0)', offset: 0.86, easing: 'ease-in' },
            { opacity: 0, transform: 'translateY(-8px)' },
          ],
      { duration: 2400, fill: 'both' },
    )
    await completionAnimation?.finished
    await window.quickplay.onboarding!.finish()
  }
  catch {
    if (!mounted)
      return
    complete.value = false
    failed.value = true
    busy.value = false
    await nextTick()
    heading.value?.focus({ preventScroll: true })
  }
  finally {
    completionAnimation = undefined
  }
}

onMounted(async () => {
  mounted = true
  const desktop = window.quickplay
  const bridge = desktop?.onboarding
  if (!bridge)
    return

  const native = desktop.platform
  platform.value = native === 'darwin' ? 'mac' : native === 'win32' ? 'win' : 'other'
  quality.value = qualityPreference().get()
  void desktop.notify.settings().then((settings) => {
    notify.value = settings.enabled
  }).catch(() => {})

  try {
    const session = await bridge.ready()
    systemLocale.value = systemDisplayLocale(session.languages)
    const stored = localStorage.getItem(LOCALE_COOKIE_KEY)
    const choice = isSupportedLocale(stored) ? stored : systemLocale.value
    if (locale.value !== choice)
      await setLocale(choice)
  }
  catch {
    // Keep the default language available if initialization fails.
  }

  if (!mounted)
    return
  ready.value = true
  await nextTick()

  if (!mounted)
    return
  document.addEventListener('visibilitychange', enterWhenVisible)
  enterWhenVisible()
  await bridge.reveal(!motionReduced())
})

onBeforeUnmount(() => {
  mounted = false
  completionAnimation?.cancel()
  document.removeEventListener('visibilitychange', enterWhenVisible)
})
</script>

<template>
  <main class="qp-shell qp-onboard text-default antialiased" :data-platform="platform" :data-revealed="revealed || undefined">
    <header class="qp-drag qp-topbar qp-onboard-topbar">
      <span>{{ t('onboarding.title') }}</span>
    </header>

    <div v-if="!complete" class="qp-onboard-stage">
      <div class="qp-onboard-progress">
        <div class="qp-onboard-track" aria-hidden="true">
          <span v-for="(item, index) in stages" :key="item" :data-state="index === step ? 'current' : index < step ? 'complete' : undefined" />
        </div>
        <p>{{ t('onboarding.progress', { current: step + 1, total: stages.length }) }}</p>
      </div>
      <Transition
        name="qp-onboard-step"
        mode="out-in"
        @before-enter="startStepTransition"
        @before-leave="startStepTransition"
        @after-enter="finishStepTransition"
      >
        <div :key="stage" class="qp-onboard-step qp-scroll">
          <div class="qp-onboard-panel">
            <div class="qp-onboard-intro">
              <h1 ref="heading" tabindex="-1" class="text-highlighted">
                {{ t(`onboarding.steps.${stage}.title`) }}
              </h1>
              <p class="qp-onboard-hint">{{ t(`onboarding.steps.${stage}.hint`) }}</p>
            </div>

            <SettingsSection v-if="stage === 'language'" class="qp-onboard-options" role="group" :aria-label="t('settings.language.title')">
              <button
                v-for="option in LANGUAGE_OPTIONS"
                :key="option.code"
                type="button"
                class="qp-onboard-row"
                :aria-pressed="locale === option.code"
                :disabled="busy"
                @click="chooseLanguage(option.code)"
              >
                <span>{{ option.name }}</span>
                <small v-if="systemLocale === option.code">{{ t('onboarding.systemLanguage') }}</small>
                <UIcon v-if="locale === option.code" name="i-lucide-check" class="qp-onboard-check size-4" aria-hidden="true" />
              </button>
            </SettingsSection>

            <SettingsSection v-else-if="stage === 'theme'" class="qp-onboard-options" role="group" :aria-label="t('settings.appearance.colorGroup')">
              <button
                v-for="option in THEME_OPTIONS"
                :key="option.value"
                type="button"
                class="qp-onboard-row"
                :aria-pressed="theme === option.value"
                @click="chooseTheme(option.value)"
              >
                <UIcon :name="option.icon" class="size-4 shrink-0 text-muted" aria-hidden="true" />
                <span>{{ t(option.labelKey) }}</span>
                <UIcon v-if="theme === option.value" name="i-lucide-check" class="qp-onboard-check size-4" aria-hidden="true" />
              </button>
            </SettingsSection>

            <div v-else-if="stage === 'providers'" class="qp-onboard-provider">
              <ProviderAccounts inline />
            </div>

            <ShortcutEditor v-else-if="stage === 'shortcuts'" ref="shortcutEditor" />

            <SettingsSection v-else class="qp-onboard-options">
              <div class="qp-onboard-row">
                <label for="onboarding-quality">{{ t('settings.quality.title') }}</label>
                <USelect
                  id="onboarding-quality"
                  v-model="quality"
                  :items="qualityItems"
                  :disabled="busy"
                  class="qp-onboard-select"
                  size="lg"
                />
              </div>
              <label class="qp-onboard-row">
                <span>{{ t('settings.notify.enabled') }}</span>
                <input v-model="notify" type="checkbox" :disabled="busy">
              </label>
            </SettingsSection>
            <p v-if="failed" class="qp-onboard-error" role="alert">{{ t('onboarding.error') }}</p>
          </div>
        </div>
      </Transition>
    </div>

    <footer v-if="!complete" class="qp-onboard-actions">
      <button v-if="step > 0" type="button" :disabled="navigationBusy" @click="changeStep(-1)">{{ t('onboarding.back') }}</button>
      <button
        v-if="stage === 'providers'"
        type="button"
        class="qp-onboard-skip"
        @click="changeStep(1)"
      >{{ t('onboarding.skipProvider') }}</button>
      <button
        type="button"
        class="qp-onboard-primary"
        :disabled="navigationBusy"
        @click="stage === 'playback' ? finish() : changeStep(1)"
      >{{ t(stage === 'playback' ? 'onboarding.finish' : 'onboarding.continue') }}</button>
    </footer>

    <section v-else class="qp-onboard-completion">
      <div ref="completionCard" class="qp-onboard-intro qp-onboard-panel">
        <UIcon name="i-lucide-circle-check" class="qp-onboard-completion-icon" aria-hidden="true" />
        <h1 ref="completionHeading" tabindex="-1" class="text-highlighted">{{ t('onboarding.complete.title') }}</h1>
        <p class="qp-onboard-hint">{{ t('onboarding.complete.hint') }}</p>
      </div>
    </section>
  </main>
</template>

<style src="~/assets/css/settings/shell.css"></style>
<style scoped src="~/assets/css/onboarding.css"></style>
