<script setup lang="ts">
import gsap from 'gsap'
import type { PlayPayload } from '#shared/player'
import { motionReduced } from '~/utils/motion'
import { playTrackPayload, usePlayer } from '~/composables/usePlayer'

definePageMeta({ layout: 'player' })

const { t } = useI18n()

const { state, resume, toggle, next, previous, seek } = usePlayer()

const payload = shallowRef<PlayPayload | null>(null)
const failure = ref(false)
const busy = ref(false)

const pill = ref<HTMLElement | null>(null)
const rail = ref<HTMLElement | null>(null)

/** While the pointer is on the rail the bar previews the target, not the playhead. */
const scrubbing = ref(false)
const scrubRatio = ref(0)

const coverFailed = ref(false)

const title = computed(() => payload.value?.name || t('player.empty'))
const artist = computed(() => payload.value?.artist ?? '')
const provider = computed(() => payload.value?.provider ?? 'qqmusic')
const hasTrack = computed(() => payload.value !== null)

const duration = computed(() => {
  const live = state.value.duration
  if (live > 0)
    return live
  return payload.value?.duration ?? 0
})

const position = computed(() => Math.min(state.value.position, duration.value || state.value.position))

const ratio = computed(() => {
  if (scrubbing.value)
    return scrubRatio.value
  if (duration.value <= 0)
    return 0
  return Math.min(Math.max(position.value / duration.value, 0), 1)
})

const playing = computed(() => state.value.status === 'playing' || state.value.status === 'loading')

const statusText = computed(() => {
  if (failure.value)
    return t('player.failed')
  if (!hasTrack.value)
    return t('player.hint')
  if (busy.value || state.value.status === 'loading')
    return t('player.loading')
  if (state.value.status === 'error')
    return t('player.failed')
  return artist.value || t('player.unknownArtist')
})

const elapsed = computed(() => formatTime(scrubbing.value ? scrubRatio.value * duration.value : position.value))
const total = computed(() => (duration.value > 0 ? formatTime(duration.value) : ''))

const cover = computed(() => {
  if (coverFailed.value)
    return undefined
  return payload.value?.artwork ?? undefined
})

/** Source label for the provider the song came from; empty when there is none. */
const providerLabel = computed(() => {
  if (!hasTrack.value)
    return ''
  return provider.value === 'qqmusic' ? t('search.providers.qqmusic') : provider.value
})

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0)
    return '0:00'
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function togglePlayback(): void {
  if (!hasTrack.value || failure.value)
    return
  // A finished track resumes as a replay rather than a no-op pause of silence.
  if (state.value.status === 'ended') {
    seek(0)
    void resume()
    return
  }
  void toggle()
}

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    window.quickplay?.player.hide()
    return
  }
  if (event.key === ' ' && event.target === document.body) {
    event.preventDefault()
    togglePlayback()
  }
}

/** Maps a pointer position on the rail to 0..1, clamped to the track. */
function ratioAt(clientX: number): number {
  const el = rail.value
  if (!el)
    return 0
  const box = el.getBoundingClientRect()
  if (box.width <= 0)
    return 0
  return Math.min(Math.max((clientX - box.left) / box.width, 0), 1)
}

function beginScrub(event: PointerEvent): void {
  if (!hasTrack.value || duration.value <= 0)
    return
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  scrubbing.value = true
  scrubRatio.value = ratioAt(event.clientX)
}

function moveScrub(event: PointerEvent): void {
  if (!scrubbing.value)
    return
  scrubRatio.value = ratioAt(event.clientX)
}

function endScrub(event: PointerEvent): void {
  if (!scrubbing.value)
    return
  const target = ratioAt(event.clientX) * duration.value
  scrubbing.value = false
  seek(Math.max(target, 0))
}

function nudge(delta: number): void {
  if (duration.value <= 0)
    return
  seek(Math.min(Math.max(position.value + delta, 0), duration.value))
}

function hide(): void {
  window.quickplay?.player.hide()
}

function entrance(): void {
  const el = pill.value
  if (!el)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 1, scale: 1 })
    return
  }
  gsap.killTweensOf(el)
  // The pill grows out of the Dock edge. It only scales (origin at the bottom),
  // never translates: the window is exactly the capsule, so anything pushed past
  // its bounds would be clipped mid-tween.
  gsap.fromTo(el, {
    autoAlpha: 0,
    scale: 0.9,
  }, {
    autoAlpha: 1,
    scale: 1,
    duration: 0.34,
    ease: 'power3.out',
    force3D: false,
    clearProps: 'transform',
  })
}

function departure(): void {
  const el = pill.value
  if (!el)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 0 })
    return
  }
  gsap.killTweensOf(el)
  gsap.to(el, { autoAlpha: 0, scale: 0.94, duration: 0.16, ease: 'power2.in', force3D: false })
}

async function load(next: PlayPayload): Promise<void> {
  const same = payload.value !== null
    && payload.value.id === next.id
    && payload.value.provider === next.provider

  // `PLAYER_TRACK` also arrives after a page reload, so an already-live song
  // must not restart from the top of its stream. Picking it again in search is
  // a resume — the listener asked for that song, not for its first second.
  if (same && (state.value.status === 'playing' || state.value.status === 'loading'))
    return
  if (same && state.value.status === 'paused') {
    await resume()
    return
  }

  payload.value = next
  coverFailed.value = false
  failure.value = false
  busy.value = true
  try {
    const ok = await playTrackPayload(next)
    failure.value = !ok
  }
  catch {
    failure.value = true
  }
  finally {
    busy.value = false
  }
}

const bridge = import.meta.client ? window.quickplay?.player : undefined

// Handlers are registered before this point, so announcing readiness here means
// nothing sent in reply can be dropped. Without it a shortcut pressed while the
// page was hydrating would show an empty pill.
const offTrack = bridge?.onTrack((incoming) => {
  void load(incoming)
})

const offShown = bridge?.onShown(() => {
  entrance()
})

const offHidden = bridge?.onHidden(() => {
  departure()
})

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  const el = pill.value
  // Hide before the first paint so the window never flashes the pill at full
  // opacity for a frame; the entrance runs when the main process says it is up.
  // Reduced motion skips it, or a missed cue would leave the capsule invisible.
  if (el)
    gsap.set(el, motionReduced() ? { autoAlpha: 1 } : { autoAlpha: 0, scale: 0.9 })
  // Handlers exist from here on, so announcing readiness cannot lose a reply.
  bridge?.ready()
})

onScopeDispose(() => {
  offTrack?.()
  offShown?.()
  offHidden?.()
  window.removeEventListener('keydown', onKey, true)
  if (pill.value)
    gsap.killTweensOf(pill.value)
})
</script>

<template>
  <div class="qp-player-stage">
    <div
      ref="pill"
      class="qp-capsule"
      :class="[playing ? 'is-playing' : '', hasTrack ? 'has-track' : 'is-empty']"
    >
      <div class="qp-capsule-tint" aria-hidden="true">
        <img v-if="cover" :src="cover" alt="" draggable="false" decoding="async">
      </div>

      <div class="qp-capsule-row">
        <span class="qp-capsule-cover">
          <img
            v-if="cover"
            :src="cover"
            alt=""
            draggable="false"
            decoding="async"
            @error="coverFailed = true"
          >
          <UIcon v-else name="i-lucide-music" class="qp-capsule-cover-icon" aria-hidden="true" />
        </span>

        <span class="qp-capsule-copy">
          <span class="qp-capsule-title">{{ title }}</span>
          <span class="qp-capsule-meta">
            <span class="qp-capsule-artist">{{ statusText }}</span>
            <!-- The clock belongs with the track text: the seek bar stays a bare
                 line so it can hug the bottom edge without a row of its own. -->
            <template v-if="hasTrack && total">
              <span class="qp-capsule-sep" aria-hidden="true">·</span>
              <span class="qp-capsule-clock">{{ elapsed }} / {{ total }}</span>
            </template>
            <!-- A badge, not another "·"-separated item: the platform reads at a
                 glance instead of turning the meta line into a word run. -->
            <span v-if="providerLabel" class="qp-capsule-badge">
              <span class="qp-capsule-mark" aria-hidden="true">
                <QQIcon v-if="provider === 'qqmusic'" />
              </span>
              <span>{{ providerLabel }}</span>
            </span>
          </span>
        </span>

        <span class="qp-capsule-controls">
          <button
            type="button"
            class="qp-capsule-button"
            :aria-label="t('player.previous')"
            :disabled="!hasTrack"
            @click="previous()"
          >
            <UIcon name="i-lucide-skip-back" class="qp-capsule-icon" />
          </button>
          <button
            type="button"
            class="qp-capsule-button is-primary"
            :aria-label="playing ? t('player.pause') : t('player.play')"
            :disabled="!hasTrack || failure"
            @click="togglePlayback"
          >
            <UIcon
              :name="playing ? 'i-lucide-pause' : 'i-lucide-play'"
              class="qp-capsule-icon"
              :class="playing ? '' : 'is-play'"
            />
          </button>
          <button
            type="button"
            class="qp-capsule-button"
            :aria-label="t('player.next')"
            :disabled="!hasTrack"
            @click="next()"
          >
            <UIcon name="i-lucide-skip-forward" class="qp-capsule-icon" />
          </button>
          <button
            type="button"
            class="qp-capsule-button is-quiet"
            :aria-label="t('player.close')"
            @click="hide"
          >
            <UIcon name="i-lucide-x" class="qp-capsule-icon" />
          </button>
        </span>
      </div>

      <div
        ref="rail"
        class="qp-capsule-seek"
        :class="scrubbing ? 'is-scrubbing' : ''"
        role="slider"
        :aria-label="t('player.progress')"
        :aria-valuemin="0"
        :aria-valuemax="Math.round(duration)"
        :aria-valuenow="Math.round(scrubbing ? scrubRatio * duration : position)"
        :aria-valuetext="`${elapsed} / ${total || '0:00'}`"
        :aria-disabled="hasTrack ? undefined : 'true'"
        :tabindex="hasTrack ? 0 : -1"
        @pointerdown="beginScrub"
        @pointermove="moveScrub"
        @pointerup="endScrub"
        @pointercancel="endScrub"
        @keydown.left.prevent="nudge(-5)"
        @keydown.right.prevent="nudge(5)"
      >
        <span class="qp-capsule-track" aria-hidden="true">
          <span class="qp-capsule-fill" :style="{ transform: `scaleX(${ratio})` }" />
        </span>
        <span class="qp-capsule-thumb" :style="{ left: `${ratio * 100}%` }" aria-hidden="true" />
        <span v-if="scrubbing" class="qp-capsule-bubble" :style="{ left: `${ratio * 100}%` }" aria-hidden="true">
          {{ elapsed }}
        </span>
      </div>
    </div>
  </div>
</template>
