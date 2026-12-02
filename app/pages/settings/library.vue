<script setup lang="ts">
/**
 * Where the library sheet docks.
 *
 * The setting lives in the main process because the window it describes is
 * placed there — a renderer-side copy would have to be shipped over before the
 * sheet could be positioned. This page is therefore a thin editor over that
 * native value: it reads it, writes it, and follows broadcasts so a change made
 * from the panel's own handle shows up here too.
 *
 * The choice takes effect on the panel's next open. Moving a sheet out from under
 * the listener's pointer the instant they press a button would read as a
 * mis-click, so the page says so rather than pretending the panel jumped.
 */

import { librarySides, type LibrarySettings } from '#shared/library'
import { libraryShelves } from '~/utils/library-icons'

definePageMeta({ layout: 'settings' })

const { t } = useI18n()
const notice = useNoticeToast()

const bridge = import.meta.client ? window.quickplay?.library : undefined

/** False until the native value has been read, so the first pass matches the server. */
const ready = ref(false)
/**
 * The saved side.
 *
 * Starts on the product default and is corrected on mount: the prerendered HTML
 * cannot know what the listener saved, and binding straight to the native value
 * would make hydration compare two different selections.
 */
const side = ref<LibrarySettings['side']>('right')

const sides = librarySides

function label(id: LibrarySettings['side']): string {
  return t(`settings.library.sides.${id}`)
}

function hint(id: LibrarySettings['side']): string {
  return t(`settings.library.sideHints.${id}`)
}

async function choose(next: LibrarySettings['side']): Promise<void> {
  if (!bridge || side.value === next)
    return
  // Optimistic, then confirmed by the host's own reply: the stored value is the
  // authority, and a failure leaves the previous choice on screen.
  const previous = side.value
  side.value = next
  try {
    const saved = await bridge.setSide(next)
    side.value = saved.side
    notice.success(t('settings.notice.librarySideSaved'), { description: label(saved.side) })
  }
  catch {
    side.value = previous
    notice.failure(t('settings.notice.librarySideFailed'))
  }
}

const offState = bridge?.onState((incoming) => {
  side.value = incoming.side
  ready.value = true
})

onMounted(() => {
  if (!bridge) {
    ready.value = true
    return
  }
  void bridge.settings().then((saved) => {
    side.value = saved.side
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
  <SettingsPanel :title="t('settings.library.title')">
    <SettingsSection>
      <div role="radiogroup" :aria-label="t('settings.library.sideGroup')">
        <button
          v-for="option in sides"
          :key="option"
          type="button"
          role="radio"
          class="qp-lib-side-row"
          :data-side="option"
          :aria-checked="ready && side === option"
          :tabindex="side === option ? 0 : -1"
          @click="choose(option)"
        >
          <span class="qp-lib-side-preview" aria-hidden="true">
            <span class="qp-lib-side-frame" :data-side="option">
              <span class="qp-lib-side-sheet" />
              <span class="qp-lib-side-capsule" />
            </span>
          </span>
          <span class="qp-lib-side-copy">
            <span class="qp-lib-side-name">{{ label(option) }}</span>
            <span class="qp-lib-side-hint">{{ hint(option) }}</span>
          </span>
          <UIcon
            v-if="ready && side === option"
            name="i-lucide-check"
            class="size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
        </button>
      </div>

      <p class="qp-lib-side-note">
        {{ t('settings.library.sideNote') }}
      </p>
    </SettingsSection>

    <SettingsSection class="qp-lib-shelf-section">
      <div class="qp-lib-shelf-head">
        <span class="qp-lib-shelf-title">{{ t('settings.library.shelves') }}</span>
      </div>
      <div
        v-for="shelfItem in libraryShelves"
        :key="shelfItem.id"
        class="qp-lib-shelf-row"
      >
        <span class="qp-lib-shelf-icon">
          <UIcon :name="shelfItem.icon" class="size-4" aria-hidden="true" />
        </span>
        <span class="qp-lib-shelf-copy">
          <span class="qp-lib-shelf-name">{{ t(shelfItem.labelKey) }}</span>
          <span class="qp-lib-shelf-hint">{{ t(`settings.library.shelfHints.${shelfItem.id}`) }}</span>
        </span>
      </div>
    </SettingsSection>
  </SettingsPanel>
</template>

<style scoped>
.qp-lib-side-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 16px;
  padding: 14px 20px;
  border: 0;
  border-bottom: 1px solid var(--ui-border);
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

.qp-lib-side-row:last-of-type {
  border-bottom: 0;
}

.qp-lib-side-row:hover {
  background: var(--ui-bg-elevated);
}

.qp-lib-side-row[aria-checked='true'] {
  color: var(--ui-text-highlighted);
}

.qp-lib-side-row:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: -2px;
}

.qp-lib-side-preview {
  display: block;
  flex: none;
}

/* A miniature of the desktop: the sheet sits on one edge and the capsule at the
   bottom centre, so the two placements are legible without reading the label. */
.qp-lib-side-frame {
  position: relative;
  display: block;
  width: 62px;
  height: 42px;
  overflow: hidden;
  border: 1px solid var(--ui-border);
  border-radius: 7px;
  background: var(--ui-bg-muted);
}

.qp-lib-side-sheet {
  position: absolute;
  top: 5px;
  bottom: 5px;
  width: 16px;
  border-radius: 3px;
  background: var(--ui-text-highlighted);
  opacity: 0.72;
}

.qp-lib-side-frame[data-side='left'] .qp-lib-side-sheet {
  left: 4px;
}

.qp-lib-side-frame[data-side='right'] .qp-lib-side-sheet {
  right: 4px;
}

.qp-lib-side-capsule {
  position: absolute;
  bottom: 4px;
  left: 50%;
  width: 22px;
  height: 5px;
  border-radius: 999px;
  background: var(--ui-text-highlighted);
  opacity: 0.32;
  transform: translateX(-50%);
}

.qp-lib-side-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.qp-lib-side-name {
  color: var(--ui-text-highlighted);
  font-size: 14.5px;
  font-weight: 600;
}

.qp-lib-side-hint {
  color: var(--ui-text-muted);
  font-size: 12.5px;
  line-height: 17px;
}

.qp-lib-side-note {
  margin: 0;
  padding: 12px 20px 16px;
  color: var(--ui-text-muted);
  font-size: 12px;
  line-height: 17px;
}

.qp-lib-shelf-section {
  margin-top: 12px;
}

.qp-lib-shelf-head {
  padding: 12px 20px 6px;
}

.qp-lib-shelf-title {
  color: var(--ui-text-muted);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.qp-lib-shelf-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 20px;
  border-top: 1px solid var(--ui-border);
}

.qp-lib-shelf-icon {
  display: grid;
  width: 20px;
  flex: none;
  place-items: center;
  padding-top: 1px;
  color: var(--ui-text-muted);
}

.qp-lib-shelf-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.qp-lib-shelf-name {
  color: var(--ui-text-highlighted);
  font-size: 14px;
  font-weight: 600;
}

.qp-lib-shelf-hint {
  color: var(--ui-text-muted);
  font-size: 12px;
  line-height: 17px;
}
</style>
