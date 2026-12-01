<script setup lang="ts">
import gsap from 'gsap'
import {
  timelineFromLyrics,
  type LyricPlayhead,
  type LyricSourceLine,
  type LyricTokenFrame,
} from '@quickplay/lyrics'
import {
  clampLyricFont,
  LYRIC_FONT_DEFAULT,
  LYRIC_FONT_MAX,
  LYRIC_FONT_MIN,
  LYRIC_FONT_STEP,
  type LyricClock,
} from '#shared/lyrics'
import { motionReduced } from '~/utils/motion'

definePageMeta({ layout: 'lyrics' })

const { t } = useI18n()

type SheetStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'failed'

const clock = shallowRef<LyricClock | null>(null)
const lines = shallowRef<LyricSourceLine[]>([])
const status = ref<SheetStatus>('idle')
const fontSize = ref(LYRIC_FONT_DEFAULT)
const locked = ref(false)
const hot = ref(false)
const duration = ref(0)

const card = ref<HTMLElement | null>(null)
const lineEl = ref<HTMLElement | null>(null)
const dotsEl = ref<HTMLElement | null>(null)

const playhead = shallowRef<LyricPlayhead>(timelineFromLyrics([]).stateAt(0))

const timeline = computed(() => timelineFromLyrics(lines.value, {
  duration: duration.value > 0 ? duration.value : null,
}))

const frameIndex = computed(() => playhead.value.frame?.index ?? -1)

const mode = computed<'message' | 'line' | 'dots'>(() => {
  if (!clock.value || status.value !== 'ready')
    return 'message'
  const head = playhead.value
  // An interlude and a long rest are the same look: the line has left, and the
  // indicator is what the sheet is showing. The package already decided which.
  if (head.phase === 'dots' || !head.frame || head.frame.kind !== 'line')
    return 'dots'
  return 'line'
})

const tokens = computed(() => (mode.value === 'line' ? playhead.value.frame?.tokens ?? [] : []))

const previousText = computed(() => neighbour(-1))
const nextText = computed(() => neighbour(1))
const translation = computed(() => (
  mode.value === 'line' ? playhead.value.frame?.translation?.trim() || '' : ''
))

const message = computed(() => {
  if (!clock.value || status.value === 'idle')
    return t('lyrics.idle')
  if (status.value === 'loading')
    return t('lyrics.loading')
  if (status.value === 'failed')
    return t('lyrics.failed')
  return t('lyrics.empty')
})

const spoken = computed(() => {
  if (mode.value === 'line')
    return playhead.value.frame?.text ?? ''
  if (mode.value === 'message')
    return message.value
  return ''
})

const songName = computed(() => clock.value?.name || t('lyrics.title'))

let ticket = 0
let painted = ''
let frame = 0
let dotsTween: gsap.core.Tween | undefined
let leaving = false

/** The line before or after the one on screen, skipping unsung frames. */
function neighbour(offset: -1 | 1): string {
  if (status.value !== 'ready')
    return ''
  const frames = timeline.value.frames
  const index = frameIndex.value
  if (offset === 1 && index < 0) {
    const first = frames.find(item => item.kind === 'line')
    return first?.text ?? ''
  }
  const frameAt = frames[index + offset]
  return frameAt?.kind === 'line' ? frameAt.text : ''
}

/**
 * A space belongs between words, not between glyphs.
 *
 * The tokenizer drops whitespace, so "我爱你 baby" would otherwise close up.
 * CJK stays tight; a mark stays attached to the note it was folded into.
 * The gap is margin: a trailing space inside an inline box collapses.
 */
function hasGap(index: number): boolean {
  const token = tokens.value[index]
  const next = tokens.value[index + 1]
  if (!token || !next)
    return false
  if (token.script === 'symbol' || next.script === 'symbol')
    return false
  return !(token.script === 'cjk' && next.script === 'cjk')
}

/** How much of this token is filled, as a percentage the gradient can clip to. */
function tokenFill(index: number): string {
  const head = playhead.value
  if (!head.revealing)
    return '100%'
  if (index < head.token)
    return '100%'
  if (index > head.token)
    return '0%'
  return `${Math.round(head.progress * 1000) / 10}%`
}

function currentSeconds(sample: LyricClock): number {
  if (!sample.playing)
    return sample.position
  // `at` is Date.now(), so the advance has to be measured on the same clock.
  // The animation-frame timestamp is a different origin and would seek the line
  // to the end of the song on the first paint.
  const advanced = sample.position + Math.max(0, Date.now() - sample.at) / 1000
  return sample.duration > 0 ? Math.min(advanced, sample.duration) : advanced
}

function signature(head: LyricPlayhead): string {
  const step = head.revealing ? Math.round(head.progress * 100) : head.phase
  return `${head.frame?.index ?? -1}|${head.phase}|${head.token}|${step}`
}

function paint(): void {
  const sample = clock.value
  if (!sample || status.value !== 'ready')
    return
  const next = timeline.value.stateAt(currentSeconds(sample))
  const sign = signature(next)
  if (sign === painted)
    return
  painted = sign
  playhead.value = next
}

function tick(): void {
  paint()
  frame = requestAnimationFrame(tick)
}

async function loadSheet(sample: LyricClock): Promise<void> {
  const current = ++ticket
  if (sample.provider !== 'qqmusic') {
    lines.value = []
    status.value = 'empty'
    return
  }
  status.value = 'loading'
  const fetchLyric = window.quickplay?.providers.qqmusic.lyric
  const sheet = fetchLyric ? await fetchLyric(sample.id).catch(() => null) : null
  if (current !== ticket)
    return
  if (!clock.value || clock.value.id !== sample.id || clock.value.provider !== sample.provider)
    return
  if (!sheet) {
    lines.value = []
    status.value = 'failed'
    return
  }
  lines.value = sheet.lines.map(line => ({
    time: line.time,
    text: line.text,
    translation: line.translation,
  }))
  status.value = lines.value.length === 0 ? 'empty' : 'ready'
  painted = ''
  paint()
}

function enterLine(): void {
  const el = lineEl.value
  if (!el || leaving)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 1, y: 0 })
    return
  }
  gsap.killTweensOf(el)
  // The new line rises into the line that just left. It only moves inside the
  // card: the window is exactly the card, so a larger travel would clip.
  gsap.fromTo(el, { autoAlpha: 0, y: 12 }, {
    autoAlpha: 1,
    y: 0,
    duration: 0.42,
    ease: 'power3.out',
    force3D: false,
    clearProps: 'transform',
  })
}

function startDots(): void {
  const el = dotsEl.value
  if (!el || leaving)
    return
  const marks = el.querySelectorAll('span')
  gsap.killTweensOf(marks)
  if (motionReduced() || marks.length === 0) {
    gsap.set(marks, { autoAlpha: 1, y: 0 })
    return
  }
  dotsTween = gsap.to(Array.from(marks), {
    keyframes: [
      { autoAlpha: 0.28, y: -3, duration: 0.42 },
      { autoAlpha: 1, y: 0, duration: 0.42 },
    ],
    stagger: 0.14,
    repeat: -1,
    ease: 'sine.inOut',
    force3D: false,
  })
}

function stopDots(): void {
  dotsTween?.kill()
  dotsTween = undefined
  const el = dotsEl.value
  if (el)
    gsap.killTweensOf(el.querySelectorAll('span'))
}

function stepFont(direction: -1 | 1): void {
  const next = clampLyricFont(fontSize.value + direction * LYRIC_FONT_STEP)
  if (next === fontSize.value)
    return
  fontSize.value = next
  window.quickplay?.lyrics.setFont(next)
}

function setLocked(next: boolean): void {
  window.quickplay?.lyrics.lock(next)
}

function hide(): void {
  window.quickplay?.lyrics.hide()
}

function onKey(event: KeyboardEvent): void {
  if (event.key !== 'Escape')
    return
  event.preventDefault()
  hide()
}

function entrance(): void {
  leaving = false
  const el = card.value
  if (!el)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 1, scale: 1, y: 0 })
    return
  }
  gsap.killTweensOf(el)
  gsap.fromTo(el, { autoAlpha: 0, scale: 0.96, y: 8 }, {
    autoAlpha: 1,
    scale: 1,
    y: 0,
    duration: 0.34,
    ease: 'power3.out',
    force3D: false,
    clearProps: 'transform',
  })
}

function departure(): void {
  leaving = true
  stopDots()
  const el = card.value
  if (!el)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 0 })
    return
  }
  gsap.killTweensOf(el)
  gsap.to(el, { autoAlpha: 0, scale: 0.98, y: 6, duration: 0.16, ease: 'power2.in', force3D: false })
}

watch(frameIndex, () => {
  void nextTick(() => enterLine())
})

// Phase can already be `dots` when the sheet arrives (an intro), so watching
// the phase alone would miss the first indicator. The mode is what is mounted.
// Stop the pulse before the dots unmount; the line entrance waits for the new
// node, which does not exist until the patch.
watch(mode, (next) => {
  if (next !== 'dots')
    stopDots()
  void nextTick(() => {
    if (next === 'dots')
      startDots()
    else if (next === 'line')
      enterLine()
  })
})

const bridge = import.meta.client ? window.quickplay?.lyrics : undefined

const offState = bridge?.onState((incoming) => {
  fontSize.value = incoming.fontSize
  locked.value = incoming.locked
})

const offClock = bridge?.onClock((incoming) => {
  const previous = clock.value
  clock.value = incoming
  if (incoming.duration !== duration.value)
    duration.value = incoming.duration
  if (!previous || previous.provider !== incoming.provider || previous.id !== incoming.id)
    void loadSheet(incoming)
})

const offShown = bridge?.onShown(() => {
  entrance()
})

const offHidden = bridge?.onHidden(() => {
  hot.value = false
  departure()
})

const offHover = bridge?.onHover((value) => {
  hot.value = value
})

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  const el = card.value
  if (el)
    gsap.set(el, motionReduced() ? { autoAlpha: 1 } : { autoAlpha: 0, y: 8, scale: 0.96 })
  frame = requestAnimationFrame(tick)
  bridge?.ready()
})

onScopeDispose(() => {
  offState?.()
  offClock?.()
  offShown?.()
  offHidden?.()
  offHover?.()
  if (!import.meta.client)
    return
  window.removeEventListener('keydown', onKey, true)
  cancelAnimationFrame(frame)
  stopDots()
  if (card.value)
    gsap.killTweensOf(card.value)
  if (lineEl.value)
    gsap.killTweensOf(lineEl.value)
})
</script>

<template>
  <div class="qp-lyrics-stage">
    <article
      ref="card"
      class="qp-lyrics-card"
      :class="{ 'is-locked': locked, 'is-hot': hot }"
    >
      <button
        v-if="locked"
        type="button"
        class="qp-lyrics-button qp-lyrics-unlock"
        :aria-label="t('lyrics.unlock')"
        @click="setLocked(false)"
      >
        <UIcon name="i-lucide-lock-open" class="qp-lyrics-icon" />
      </button>
      <header class="qp-lyrics-bar">
        <span class="qp-lyrics-song">{{ songName }}</span>
        <span class="qp-lyrics-tools">
          <button
            type="button"
            class="qp-lyrics-button"
            :aria-label="t('lyrics.smaller')"
            :disabled="fontSize <= LYRIC_FONT_MIN"
            @click="stepFont(-1)"
          >
            <UIcon name="i-lucide-minus" class="qp-lyrics-icon" />
          </button>
          <span class="qp-lyrics-size">{{ fontSize }}</span>
          <button
            type="button"
            class="qp-lyrics-button"
            :aria-label="t('lyrics.larger')"
            :disabled="fontSize >= LYRIC_FONT_MAX"
            @click="stepFont(1)"
          >
            <UIcon name="i-lucide-plus" class="qp-lyrics-icon" />
          </button>
          <button
            type="button"
            class="qp-lyrics-button"
            :aria-label="t('lyrics.lock')"
            @click="setLocked(true)"
          >
            <UIcon name="i-lucide-lock" class="qp-lyrics-icon" />
          </button>
          <button
            type="button"
            class="qp-lyrics-button"
            :aria-label="t('lyrics.close')"
            @click="hide"
          >
            <UIcon name="i-lucide-x" class="qp-lyrics-icon" />
          </button>
        </span>
      </header>

      <div class="qp-lyrics-copy" :style="{ fontSize: `${fontSize}px` }">
        <p class="qp-lyrics-context">
          {{ previousText }}
        </p>
        <div class="qp-lyrics-hero">
          <p
            v-if="mode === 'line'"
            :key="frameIndex"
            ref="lineEl"
            class="qp-lyrics-line"
          >
            <span
              v-for="(token, index) in tokens"
              :key="`${frameIndex}-${index}`"
              class="qp-lyrics-token"
              :class="hasGap(index) ? 'has-gap' : ''"
              :style="{ '--fill': tokenFill(index) }"
            >{{ token.text }}</span>
          </p>
          <div
            v-else-if="mode === 'dots'"
            ref="dotsEl"
            class="qp-lyrics-dots"
            aria-hidden="true"
          >
            <span /><span /><span />
          </div>
          <p v-else class="qp-lyrics-message">
            {{ message }}
          </p>
          <p v-if="translation" class="qp-lyrics-translation">
            {{ translation }}
          </p>
        </div>
        <p class="qp-lyrics-context">
          {{ nextText }}
        </p>
      </div>

      <p class="qp-lyrics-sr" aria-live="polite">
        {{ spoken }}
      </p>
    </article>
  </div>
</template>
