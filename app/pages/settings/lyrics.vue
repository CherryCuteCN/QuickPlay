<script setup lang="ts">
/**
 * The floating lyric card's own settings.
 *
 * The card has a face and a size, and both used to be reachable only from the card
 * itself — the size from its hover bar, the face not at all. They are preferences,
 * not window properties: they survive a restart, and they should be settable
 * without opening the overlay first. So this page owns them, and the native side
 * is the single source of truth: it stores the pair, resizes the card when the size
 * changes, and broadcasts the result to both lyrics windows.
 *
 * The face can be set two ways, and they stack rather than compete: a font *file* the
 * listener picked (installed, first in the list) and a *family* name from the presets
 * or their own typing (kept behind the file, so an unloadable file still leaves a
 * readable line). The file's bytes never come here — only its name — because the
 * preview registers it through the same `FontFace` helper the overlay uses.
 *
 * The page therefore renders the *native* value and never keeps a competing copy.
 * The one exception is the first paint: the prerendered HTML cannot know what the
 * listener saved, so it shows the defaults until mount, exactly like the theme and
 * quality pages.
 */

import {
  clampLyricFont,
  LYRIC_DISPLAY_DEFAULTS,
  LYRIC_FONT_DEFAULT,
  LYRIC_FONT_FAMILY_DEFAULT,
  LYRIC_FONT_MAX,
  LYRIC_FONT_MIN,
  LYRIC_FONT_STEP,
  lyricFontStack,
  sanitizeLyricFontFamily,
  type LyricFacePick,
} from '#shared/lyrics'
import { LYRIC_FACES, LYRIC_FACE_SAMPLE, matchLyricFace } from '~/utils/lyrics-font'
import { ensureLyricFace, invalidateLyricFace } from '~/utils/lyric-face-file'

definePageMeta({ layout: 'settings' })

const { t } = useI18n()
const notice = useNoticeToast()

const bridge = import.meta.client ? window.quickplay?.lyrics : undefined

/** False until the native value has been read, so the first pass matches the server. */
const ready = ref(false)
const fontSize = ref(LYRIC_FONT_DEFAULT)
const showTranslation = ref(LYRIC_DISPLAY_DEFAULTS.showTranslation)
const showRomanization = ref(LYRIC_DISPLAY_DEFAULTS.showRomanization)
const fontFamily = ref(LYRIC_FONT_FAMILY_DEFAULT)
/** The installed font file's name, or empty. Presence is what puts it first in the list. */
const faceFile = ref('')
/** Set while the native picker is open, so the button cannot be pressed twice. */
const picking = ref(false)
/** Set when a chosen file was refused, so the page can say why. */
const pickRejected = ref<LyricFacePick['rejected']>(null)
/**
 * Set when the chosen file could not be parsed into a usable face.
 *
 * The card copes by falling back to the app face, but a silent fallback is worse than
 * a visible one: the page would still say the file is in use while the words were
 * painted in something else. Only the renderer can tell — parsing is a `FontFace`
 * load — so the answer comes from {@link ensureLyricFace} rather than from the main
 * process, which only ever saw bytes.
 */
const faceFailed = ref(false)

/**
 * Registers the stored file and records whether it actually parsed.
 *
 * Called from every point the file can change, because the flag has to track the
 * current file rather than the one that was current when the page opened.
 */
async function refreshFace(): Promise<boolean> {
  invalidateLyricFace()
  const ok = await ensureLyricFace()
  faceFailed.value = !ok && faceFile.value.length > 0
  return ok
}

/** What the preview paints: the same list the card gets. */
const faceStack = computed(() => lyricFontStack({ fontFamily: fontFamily.value, faceFile: faceFile.value }))

/** The preset the stored stack belongs to, or null when it is a custom one. */
const activeFace = computed(() => matchLyricFace(fontFamily.value))
const customFamily = ref('')
/**
 * True once the listener has typed into the field without applying it.
 *
 * Kept so an unrelated broadcast — the capsule's stepper changing the size, say —
 * cannot overwrite half-typed text with the last applied stack.
 */
const customDirty = ref(false)

const canDecrease = computed(() => fontSize.value > LYRIC_FONT_MIN)
const canIncrease = computed(() => fontSize.value < LYRIC_FONT_MAX)

/* ---- size ---------------------------------------------------------------- */

/** Every change goes through the native side, which clamps, stores, and resizes. */
function applySize(value: number) {
  const next = clampLyricFont(value)
  bridge?.setFont(next)
  // Optimistic on purpose: the broadcast back is the authority, but a slider that
  // waits a round trip to move its own thumb feels broken while dragging.
  fontSize.value = next
}

function stepSize(direction: -1 | 1) {
  applySize(fontSize.value + direction * LYRIC_FONT_STEP)
}

function onSizeInput(event: Event) {
  applySize(Number((event.target as HTMLInputElement).value))
}

/* ---- face ---------------------------------------------------------------- */

/** Writes a family list to the card. Empty restores the app's own face. */
function applyFamily(stack: string) {
  const next = sanitizeLyricFontFamily(stack)
  bridge?.setFace(next)
  fontFamily.value = next
}

function chooseFace(id: string) {
  const face = LYRIC_FACES.find(candidate => candidate.id === id)
  if (!face)
    return
  applyFamily(face.stack)
  // The field stages a *custom* face; leaving a stale string in it after picking a
  // preset would read as though both were applied.
  customFamily.value = ''
  customDirty.value = false
}

function onCustomInput(event: Event) {
  customFamily.value = (event.target as HTMLInputElement).value
  customDirty.value = true
}

/**
 * Applies the typed family.
 *
 * Typed as a CSS list rather than a single name, so `"Songti SC", serif` works and
 * a listener who wants a fallback chain gets one. A string the shared guard rejects
 * (it may not spell a whole declaration) falls back to the inherited face, which is
 * why the field says so before the press rather than after.
 */
function applyCustom() {
  const next = sanitizeLyricFontFamily(customFamily.value)
  if (customInvalid.value) {
    // The guard's answer for an unusable list is the same as for an empty one,
    // so applying silently would look like the press did nothing.
    notice.failure(t('settings.notice.customRejected'))
    return
  }
  applyFamily(next)
  customFamily.value = next
  customDirty.value = false
  notice.success(t('settings.notice.customApplied'), { description: next || undefined })
}

/**
 * True when what is typed is not a family list at all.
 *
 * Worth telling the listener, because the guard's answer for an unusable string and
 * for an empty one is the same — "inherit the app face" — so silently applying it
 * would look like the click did nothing.
 */
const customInvalid = computed(() => customDirty.value
  && customFamily.value.trim().length > 0
  && sanitizeLyricFontFamily(customFamily.value) === LYRIC_FONT_FAMILY_DEFAULT)

/** Whether Apply would change anything. */
const customPending = computed(() => customDirty.value
  && !customInvalid.value
  && sanitizeLyricFontFamily(customFamily.value) !== fontFamily.value)

/* ---- font file ----------------------------------------------------------- */

/**
 * Opens the native picker and adopts what came back.
 *
 * The dialog is main-process work — a sandboxed renderer cannot see a path — so the
 * page only learns the file's name, and only through the broadcasts that follow: the
 * adopted name arrives on `onState` and the "re-read the bytes" cue on `onFace`. The
 * name is also taken straight from the reply here, which is what lets the press
 * report its own outcome instead of guessing at it from a broadcast that a
 * same-named replacement would not even trigger.
 */
async function pickFaceFile() {
  if (!bridge || picking.value)
    return
  picking.value = true
  pickRejected.value = null
  try {
    const picked = await bridge.pickFace()
    if (picked.rejected) {
      pickRejected.value = picked.rejected
      notice.failure(t('settings.notice.fontFailed'), {
        description: t('settings.notice.fontFailedDetail'),
      })
      return
    }
    if (!picked.name)
      return
    // A name is not an answer: whether the file is actually a font is only
    // knowable once the renderer parses it. Reading it here rather than waiting
    // for the broadcast keeps the confirmation tied to *this* pick — the
    // broadcast only says "something changed".
    faceFile.value = picked.name
    const ok = await refreshFace()
    if (ok)
      notice.success(t('settings.notice.fontApplied'), { description: picked.name })
    else
      notice.failure(t('settings.notice.fontFailed'), { description: t('settings.lyrics.fileFailedNote') })
  }
  catch {
    // A dialog that failed to open leaves the current face in place; there is
    // nothing to report beyond that.
    notice.failure(t('settings.notice.fontFailed'))
  }
  finally {
    picking.value = false
  }
}

function clearFaceFile() {
  bridge?.clearFace()
  notice.success(t('settings.notice.fontRemoved'))
}

/** What the row says under the file name: working, failed, or a hint when empty. */
const fileNote = computed(() => {
  if (faceFile.value.length === 0)
    return t('settings.lyrics.fileHint')
  return faceFailed.value ? t('settings.lyrics.fileFailedNote') : t('settings.lyrics.fileActive')
})

/* ---- reading and following the native value ------------------------------ */

const offState = bridge?.onState((incoming) => {
  fontSize.value = incoming.fontSize
  showTranslation.value = incoming.showTranslation
  showRomanization.value = incoming.showRomanization
  fontFamily.value = incoming.fontFamily
  // A preset writes its own sample into the rows, so a field still showing the
  // previous custom stack would claim there is one applied. Half-typed text is left
  // alone: a broadcast can also be the capsule's stepper, and losing what was being
  // typed because the size changed elsewhere is worse than a stale field.
  if (!customDirty.value)
    customFamily.value = matchLyricFace(incoming.fontFamily) ? '' : incoming.fontFamily
  // The name is all the page gets from the broadcast; the bytes arrive through the
  // separate face cue below. Tracking the name here only keeps the label current —
  // re-registering from both would read the file twice for one change.
  if (incoming.faceFile !== faceFile.value)
    faceFile.value = incoming.faceFile
  // The first broadcast is the saved value. Until it lands, nothing is marked as
  // selected — a checkmark on "match the app" for a listener who saved a serif is
  // worse than a beat with none.
  ready.value = true
})

// The bytes can change without the name changing — picking two different files that
// share a filename, or replacing one in place. The name comparison above misses that,
// so the explicit signal covers it.
const offFace = bridge?.onFace(() => {
  void refreshFace()
})

onMounted(() => {
  // `sync` asks the main process for a broadcast, which arrives through `onState`.
  // Without a desktop bridge the page keeps the defaults and still paints; it then
  // reads as a preview rather than pretending the setting stuck.
  if (!bridge) {
    ready.value = true
    return
  }
  bridge.sync()
  // The preview paints with the same registered `FontFace` the card uses, and a page
  // opened long after a file was picked gets no face cue to react to — so the
  // registration is kicked off here too, and its result decides whether the row says
  // the file is working or that it could not be read.
  void refreshFace()
})

onScopeDispose(() => {
  offState?.()
  offFace?.()
})
</script>

<template>
  <SettingsPanel :title="t('settings.lyrics.title')">
    <SettingsSection class="qp-lyric-display">
      <SettingsSwitch
        v-model="showTranslation"
        :disabled="!ready || !bridge"
        :label="t('settings.lyrics.showTranslation')"
        @update:model-value="bridge?.setDisplay('showTranslation', $event)"
      />
      <SettingsSwitch
        v-model="showRomanization"
        :disabled="!ready || !bridge"
        :label="t('settings.lyrics.showRomanization')"
        @update:model-value="bridge?.setDisplay('showRomanization', $event)"
      />
    </SettingsSection>

    <SettingsSection class="qp-lyric-section">
      <div class="qp-lyric-size">
        <span class="qp-lyric-size-head">
          <span class="qp-lyric-size-label">{{ t('settings.lyrics.size') }}</span>
          <span class="qp-lyric-size-value">{{ fontSize }}px</span>
        </span>

        <div class="qp-lyric-size-controls">
          <button
            type="button"
            class="qp-lyric-size-step"
            :aria-label="t('settings.lyrics.smaller')"
            :disabled="!canDecrease"
            @click="stepSize(-1)"
          >
            <UIcon name="i-lucide-minus" class="size-4" aria-hidden="true" />
          </button>

          <input
            :value="fontSize"
            type="range"
            class="qp-lyric-size-range"
            :min="LYRIC_FONT_MIN"
            :max="LYRIC_FONT_MAX"
            :step="LYRIC_FONT_STEP"
            :aria-label="t('settings.lyrics.size')"
            :aria-valuetext="`${fontSize}px`"
            :style="{ '--qp-level': `${((fontSize - LYRIC_FONT_MIN) / (LYRIC_FONT_MAX - LYRIC_FONT_MIN)) * 100}%` }"
            @input="onSizeInput"
          >

          <button
            type="button"
            class="qp-lyric-size-step"
            :aria-label="t('settings.lyrics.larger')"
            :disabled="!canIncrease"
            @click="stepSize(1)"
          >
            <UIcon name="i-lucide-plus" class="size-4" aria-hidden="true" />
          </button>
        </div>

        <p class="qp-lyric-hint">
          {{ t('settings.lyrics.sizeHint', { min: LYRIC_FONT_MIN, max: LYRIC_FONT_MAX }) }}
        </p>
      </div>

      <!-- Inside the size card, under the slider: the preview is what both controls
           below change, so it belongs where the change is made rather than as a
           separate panel the eye has to connect back. -->
      <div class="qp-lyric-preview" :style="{ fontFamily: faceStack || undefined }">
        <span class="qp-lyric-preview-text" :style="{ fontSize: `${Math.round(fontSize * 0.62)}px` }">
          {{ LYRIC_FACE_SAMPLE }}
        </span>
      </div>
    </SettingsSection>

    <SettingsSection class="qp-lyric-section">
      <div class="qp-lyric-head">
        <span class="qp-lyric-head-title">{{ t('settings.lyrics.file') }}</span>
      </div>

      <div class="qp-lyric-file">
        <div class="qp-lyric-file-copy">
          <span class="qp-lyric-file-name" :style="{ fontFamily: faceFile ? faceStack : undefined }">
            {{ faceFile || t('settings.lyrics.fileNone') }}
          </span>
          <span class="qp-lyric-file-note">
            {{ fileNote }}
          </span>
        </div>

        <div class="qp-lyric-file-actions">
          <button
            type="button"
            class="qp-lyric-file-button"
            :disabled="picking"
            @click="pickFaceFile"
          >
            <UIcon name="i-lucide-folder-open" class="size-4" aria-hidden="true" />
            {{ faceFile ? t('settings.lyrics.fileReplace') : t('settings.lyrics.filePick') }}
          </button>
          <button
            v-if="faceFile"
            type="button"
            class="qp-lyric-file-button is-quiet"
            @click="clearFaceFile"
          >
            {{ t('settings.lyrics.fileRemove') }}
          </button>
        </div>
      </div>

      <p v-if="pickRejected === 'too-large'" class="qp-lyric-hint is-warning qp-lyric-file-warning">
        {{ t('settings.lyrics.fileTooLarge') }}
      </p>
      <p v-else-if="faceFailed" class="qp-lyric-hint is-warning qp-lyric-file-warning">
        {{ t('settings.lyrics.fileFailed') }}
      </p>
    </SettingsSection>

    <SettingsSection class="qp-lyric-section">
      <div class="qp-lyric-head">
        <span class="qp-lyric-head-title">{{ t('settings.lyrics.face') }}</span>
      </div>

      <div role="radiogroup" :aria-label="t('settings.lyrics.face')">
        <button
          v-for="face in LYRIC_FACES"
          :key="face.id"
          type="button"
          role="radio"
          class="qp-lyric-row"
          :data-face="face.id"
          :aria-checked="ready && activeFace?.id === face.id"
          :style="{ fontFamily: face.stack || undefined }"
          @click="chooseFace(face.id)"
        >
          <span class="qp-lyric-row-copy">
            <span class="qp-lyric-row-name">{{ t(`settings.lyrics.faces.${face.id}`) }}</span>
            <span class="qp-lyric-row-sample" :style="{ fontSize: `${Math.round(fontSize * 0.42)}px` }">
              {{ LYRIC_FACE_SAMPLE }}
            </span>
          </span>
          <UIcon
            v-if="ready && activeFace?.id === face.id"
            name="i-lucide-check"
            class="size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
        </button>
      </div>
    </SettingsSection>

    <SettingsSection class="qp-lyric-section">
      <div class="qp-lyric-custom">
        <label class="qp-lyric-custom-label" for="qp-lyric-family">
          {{ t('settings.lyrics.custom') }}
        </label>
        <div class="qp-lyric-custom-row">
          <input
            id="qp-lyric-family"
            :value="customFamily"
            type="text"
            class="qp-lyric-custom-input"
            spellcheck="false"
            autocomplete="off"
            :placeholder="t('settings.lyrics.customPlaceholder')"
            @input="onCustomInput"
            @keydown.enter.prevent="applyCustom"
          >
          <button
            type="button"
            class="qp-lyric-custom-apply"
            :disabled="!customPending"
            @click="applyCustom"
          >
            {{ t('settings.lyrics.customApply') }}
          </button>
        </div>
        <p v-if="customInvalid" class="qp-lyric-hint is-warning">
          {{ t('settings.lyrics.customInvalid') }}
        </p>
        <p v-else class="qp-lyric-hint">
          {{ t('settings.lyrics.customHint') }}
        </p>
      </div>
    </SettingsSection>
  </SettingsPanel>
</template>

<style scoped>
.qp-lyric-display > button + button {
  border-top: 1px solid var(--ui-border);
}

.qp-lyric-section {
  margin-top: 12px;
}

/* ---- size ---------------------------------------------------------------- */

.qp-lyric-size {
  padding: 16px 20px;
}

.qp-lyric-size-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}

.qp-lyric-size-label {
  color: var(--ui-text-highlighted);
  font-size: 15px;
  font-weight: 600;
}

.qp-lyric-size-value {
  color: var(--ui-text-muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.qp-lyric-size-controls {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
}

.qp-lyric-size-step {
  display: grid;
  width: 28px;
  height: 28px;
  flex: none;
  place-items: center;
  border: 1px solid var(--ui-border);
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
  transition:
    background-color 0.18s ease,
    color 0.18s ease;
}

.qp-lyric-size-step:hover:not(:disabled) {
  background: var(--ui-bg-elevated);
  color: var(--ui-text-highlighted);
}

.qp-lyric-size-step:disabled {
  opacity: 0.35;
  cursor: default;
}

.qp-lyric-size-step:focus-visible,
.qp-lyric-custom-input:focus-visible,
.qp-lyric-custom-apply:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}

/* A native range carries drag, click-to-jump, and every keyboard contract for
   free; only the track and thumb are painted here.

   The two vendor tracks are separate rules on purpose: a selector list may not mix
   `::-webkit-` and `::-moz-` pseudo-elements — a browser drops the whole rule when
   one selector in the list is unknown, which would leave the track unpainted. */
.qp-lyric-size-range {
  min-width: 0;
  flex: 1;
  height: 18px;
  margin: 0;
  background: transparent;
  cursor: default;
  appearance: none;
  -webkit-appearance: none;
}

.qp-lyric-size-range::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 999px;
  background: linear-gradient(
    to right,
    var(--ui-primary) 0 var(--qp-level),
    var(--ui-border-accented) var(--qp-level) 100%
  );
}

.qp-lyric-size-range::-moz-range-track {
  height: 4px;
  border-radius: 999px;
  background: linear-gradient(
    to right,
    var(--ui-primary) 0 var(--qp-level),
    var(--ui-border-accented) var(--qp-level) 100%
  );
}

.qp-lyric-size-range::-webkit-slider-thumb {
  width: 12px;
  height: 12px;
  margin-top: -4px;
  border: 0;
  border-radius: 50%;
  background: var(--ui-text-highlighted);
  box-shadow: 0 1px 3px var(--qp-shadow);
  appearance: none;
  -webkit-appearance: none;
}

.qp-lyric-size-range::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border: 0;
  border-radius: 50%;
  background: var(--ui-text-highlighted);
  box-shadow: 0 1px 3px var(--qp-shadow);
}

.qp-lyric-size-range:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 4px;
  border-radius: 999px;
}

.qp-lyric-hint {
  margin: 10px 0 0;
  color: var(--ui-text-muted);
  font-size: 12px;
  line-height: 17px;
}

.qp-lyric-hint.is-warning {
  color: var(--ui-warning);
}

/* ---- font file ----------------------------------------------------------- */

.qp-lyric-file {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 14px 20px 18px;
}

.qp-lyric-file-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.qp-lyric-file-name {
  overflow: hidden;
  color: var(--ui-text-highlighted);
  font-size: 14px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.qp-lyric-file-note {
  color: var(--ui-text-muted);
  font-size: 12px;
  line-height: 16px;
}

.qp-lyric-file-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}

.qp-lyric-file-button {
  display: inline-flex;
  height: 30px;
  align-items: center;
  gap: 6px;
  padding: 0 12px;
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  background: var(--ui-bg-elevated);
  color: var(--ui-text-highlighted);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}

.qp-lyric-file-button.is-quiet {
  border-color: transparent;
  background: transparent;
  color: var(--ui-text-muted);
}

.qp-lyric-file-button.is-quiet:hover:not(:disabled) {
  color: var(--ui-text-highlighted);
}

.qp-lyric-file-button:hover:not(:disabled) {
  background: var(--ui-bg-accented, var(--ui-bg-elevated));
}

.qp-lyric-file-button:disabled {
  opacity: 0.5;
  cursor: default;
}

.qp-lyric-file-button:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}

.qp-lyric-file-warning {
  margin: 0;
  padding: 0 20px 16px;
}

/* ---- preview ------------------------------------------------------------- */

/* Dark glass with white ink, like the card itself: the point of the preview is to
   show the face at the size it will be read on a transparent window, and a face
   judged on the settings surface would be judged in the wrong conditions. */
.qp-lyric-preview {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 92px;
  margin: 0 20px 16px;
  padding: 16px 20px;
  border-radius: 14px;
  background: var(--qp-lyric-panel);
  color: var(--qp-lyric-ink);
  text-align: center;
  text-shadow: 0 1px 2px rgb(0 0 0 / 45%);
}

.qp-lyric-preview-text {
  overflow: hidden;
  font-weight: 600;
  line-height: 1.42;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ---- face picker --------------------------------------------------------- */

.qp-lyric-head {
  padding: 12px 20px 6px;
}

.qp-lyric-head-title {
  color: var(--ui-text-muted);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.qp-lyric-row {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 12px 20px;
  border: 0;
  border-top: 1px solid var(--ui-border);
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  text-align: start;
  cursor: pointer;
  user-select: none;
  transition:
    background-color 0.2s ease,
    color 0.2s ease;
}

.qp-lyric-row:hover {
  background: var(--ui-bg-elevated);
}

.qp-lyric-row[aria-checked='true'] {
  color: var(--ui-text-highlighted);
}

.qp-lyric-row:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: -2px;
}

.qp-lyric-row-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.qp-lyric-row-name {
  font-size: 14px;
  font-weight: 600;
}

/* The sample is set in the row's own face, which is why it is here at all: a name
   like "楷体" tells the listener nothing about what the line will look like. */
.qp-lyric-row-sample {
  overflow: hidden;
  color: var(--ui-text-muted);
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ---- custom family ------------------------------------------------------- */

.qp-lyric-custom {
  padding: 16px 20px;
}

.qp-lyric-custom-label {
  color: var(--ui-text-highlighted);
  font-size: 14px;
  font-weight: 600;
}

.qp-lyric-custom-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.qp-lyric-custom-input {
  min-width: 0;
  flex: 1;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text-highlighted);
  font: inherit;
  font-size: 13px;
  user-select: text;
}

.qp-lyric-custom-input::placeholder {
  color: var(--ui-text-dimmed, var(--ui-text-muted));
}

.qp-lyric-custom-apply {
  flex: none;
  height: 32px;
  padding: 0 14px;
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  background: var(--ui-bg-elevated);
  color: var(--ui-text-highlighted);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.qp-lyric-custom-apply:disabled {
  opacity: 0.45;
  cursor: default;
}
</style>
