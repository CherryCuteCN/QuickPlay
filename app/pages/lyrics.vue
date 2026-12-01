<script setup lang="ts">
import gsap from 'gsap'
import {
  timelineFromLyrics,
  type LyricPlayhead,
  type LyricSourceLine,
} from '@quickplay/lyrics'
import {
  lyricTone,
  parseCssRgb,
  relativeLuminance,
  type LyricRect,
  type LyricTone,
} from '#shared/lyric-ink'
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
const viewportEl = ref<HTMLElement | null>(null)
const lineEl = ref<HTMLElement | null>(null)
const translationEl = ref<HTMLElement | null>(null)
const dotsEl = ref<HTMLElement | null>(null)

/** Horizontal offset of the current line, in pixels. Positive centres a short line. */
const lineShift = ref(0)
/** The translation rides its own width, so a longer gloss can be read too. */
const translationShift = ref(0)
/** True when either row is wider than the card, which is when a drag pans text. */
const overflow = ref(false)
const dragging = ref(false)

const playhead = shallowRef<LyricPlayhead>(timelineFromLyrics([]).stateAt(0))
/**
 * The frame the fill and the pan read.
 *
 * `playhead` only changes when the line, the phase, or the token changes.
 * Writing it on every animation frame would reconcile the whole line just to
 * move a gradient, which is what made the sweep step.
 */
let live: LyricPlayhead = playhead.value
/** Light until the first backdrop sample. The theme does not choose this. */
const tone = ref<LyricTone>('light')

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

const inkVars = computed(() => {
  if (tone.value === 'dark') {
    return {
      '--qp-lyric-sung': 'rgb(22 22 26)',
      '--qp-lyric-rest': 'rgb(22 22 26 / 34%)',
      '--qp-lyric-context': 'rgb(22 22 26 / 52%)',
    }
  }
  return {
    '--qp-lyric-sung': 'rgb(244 244 246)',
    '--qp-lyric-rest': 'rgb(244 244 246 / 36%)',
    '--qp-lyric-context': 'rgb(244 244 246 / 62%)',
  }
})

let ticket = 0
let painted = ''
let frame = 0
let dotsTween: gsap.core.Tween | undefined
let leaving = false
/** Where the auto-follow wants the two rows. A drag writes these directly. */
let shiftTarget = 0
let translationTarget = 0
/** Auto-follow stays out until this timestamp, so a manual pan can be read. */
let userUntil = 0
let dragOriginX = 0
let dragOriginLine = 0
let dragOriginTrans = 0

/** How long a manual pan holds before the line follows the vocal again. */
const PAN_HOLD_MS = 1800
/** Where the sung point sits across the card, leaving the rest of the line ahead. */
const PAN_ANCHOR = 0.36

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

function runOf(el: HTMLElement | null): HTMLElement | null {
  const run = el?.querySelector('.qp-lyrics-run')
  return run instanceof HTMLElement ? run : null
}

/** Shift that keeps `anchor` (a point along the row) in view, or centres a short row. */
function contentShift(content: number, view: number, anchor: number): number {
  if (content <= view + 1)
    return (view - content) / 2
  const min = view - content
  return Math.min(0, Math.max(min, view * PAN_ANCHOR - anchor))
}

/** The sung point, measured along the row rather than the card. */
function sungAnchor(run: HTMLElement): number {
  const head = live
  if (head.token < 0)
    return 0
  const token = run.querySelectorAll('.qp-lyrics-token')[head.token]
  if (!(token instanceof HTMLElement))
    return 0
  const into = head.revealing ? head.progress : 1
  const runBox = run.getBoundingClientRect()
  const tokenBox = token.getBoundingClientRect()
  return tokenBox.left - runBox.left + tokenBox.width * into
}

/**
 * Follow the vocal across a line that does not fit.
 *
 * A short row is centred. A long one slides so the syllable being sung stays
 * just left of centre and the rest of the line is waiting ahead of it. A drag
 * or a horizontal wheel holds that follow off briefly.
 */
function measure(): void {
  const line = lineEl.value
  const trans = translationEl.value
  const lineRun = runOf(line)
  const transRun = runOf(trans)
  const lineWide = !!line && !!lineRun && lineRun.scrollWidth > line.clientWidth + 1
  const transWide = !!trans && !!transRun && transRun.scrollWidth > trans.clientWidth + 1
  overflow.value = mode.value === 'line' && (lineWide || transWide)
  if (dragging.value || Date.now() < userUntil)
    return
  if (!line || !lineRun || mode.value !== 'line') {
    shiftTarget = 0
    translationTarget = 0
    return
  }
  shiftTarget = contentShift(lineRun.scrollWidth, line.clientWidth, sungAnchor(lineRun))
  if (!trans || !transRun) {
    translationTarget = 0
    return
  }
  const count = Math.max(1, tokens.value.length)
  const head = live
  const index = head.token < 0 ? 0 : head.token
  const into = head.revealing ? head.progress : 1
  const progress = Math.min(1, (index + into) / count)
  translationTarget = contentShift(transRun.scrollWidth, trans.clientWidth, transRun.scrollWidth * progress)
}

function damp(current: number, target: number): number {
  const next = current + (target - current) * 0.22
  return Math.abs(target - next) < 0.4 ? target : next
}

function easeShift(): void {
  if (dragging.value || motionReduced()) {
    lineShift.value = shiftTarget
    translationShift.value = translationTarget
    return
  }
  lineShift.value = damp(lineShift.value, shiftTarget)
  translationShift.value = damp(translationShift.value, translationTarget)
}

function runStyle(value: number): { transform: string } {
  return { transform: `translate3d(${Math.round(value * 10) / 10}px,0,0)` }
}

/** A row that already fits stays centred; only the overflowing row takes the delta. */
function clampShift(base: number, delta: number, view: number, content: number): number {
  if (content <= view + 1)
    return (view - content) / 2
  const min = view - content
  return Math.min(0, Math.max(min, base + delta))
}

function shiftBy(baseLine: number, baseTrans: number, delta: number): void {
  const line = lineEl.value
  const lineRun = runOf(line)
  if (line && lineRun) {
    const next = clampShift(baseLine, delta, line.clientWidth, lineRun.scrollWidth)
    lineShift.value = next
    shiftTarget = next
  }
  const trans = translationEl.value
  const transRun = runOf(trans)
  if (trans && transRun) {
    const next = clampShift(baseTrans, delta, trans.clientWidth, transRun.scrollWidth)
    translationShift.value = next
    translationTarget = next
  }
  userUntil = Date.now() + PAN_HOLD_MS
}

function onPanDown(event: PointerEvent): void {
  if (!overflow.value || event.button !== 0)
    return
  dragging.value = true
  dragOriginX = event.clientX
  dragOriginLine = lineShift.value
  dragOriginTrans = translationShift.value
  viewportEl.value?.setPointerCapture(event.pointerId)
}

function onPanMove(event: PointerEvent): void {
  if (!dragging.value)
    return
  shiftBy(dragOriginLine, dragOriginTrans, event.clientX - dragOriginX)
}

function onPanUp(event: PointerEvent): void {
  const view = viewportEl.value
  if (view?.hasPointerCapture(event.pointerId))
    view.releasePointerCapture(event.pointerId)
  if (!dragging.value)
    return
  dragging.value = false
  userUntil = Date.now() + PAN_HOLD_MS
}

function wheelDelta(event: WheelEvent): number {
  const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY)
  const raw = horizontal ? event.deltaX : (event.shiftKey ? event.deltaY : 0)
  if (raw === 0)
    return 0
  if (event.deltaMode === 1)
    return raw * 16
  if (event.deltaMode === 2)
    return raw * (lineEl.value?.clientWidth ?? 0)
  return raw
}

function onWheel(event: WheelEvent): void {
  const delta = wheelDelta(event)
  if (!overflow.value || delta === 0)
    return
  event.preventDefault()
  shiftBy(lineShift.value, translationShift.value, -delta)
}

/** How much of this token is filled, and how soft the moving edge is. */
function tokenFill(head: LyricPlayhead, index: number): { fill: string, feather: string } {
  if (!head.revealing || index < head.token)
    return { fill: '100%', feather: '0px' }
  if (index > head.token)
    return { fill: '0%', feather: '0px' }
  return { fill: `${Math.round(head.progress * 1000) / 10}%`, feather: '0.16em' }
}

/**
 * Write the sweep onto the tokens directly.
 *
 * The gradient is the animation. Routing it through Vue stepped it, because
 * the playhead was only published a hundred times per token.
 */
function applyFill(): void {
  const run = runOf(lineEl.value)
  if (!run || mode.value !== 'line')
    return
  const head = live
  const nodes = run.querySelectorAll('.qp-lyrics-token')
  nodes.forEach((node, index) => {
    if (!(node instanceof HTMLElement))
      return
    const next = tokenFill(head, index)
    if (node.style.getPropertyValue('--fill') !== next.fill)
      node.style.setProperty('--fill', next.fill)
    if (node.style.getPropertyValue('--feather') !== next.feather)
      node.style.setProperty('--feather', next.feather)
  })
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

function structural(head: LyricPlayhead): string {
  return `${head.frame?.index ?? -1}|${head.phase}|${head.token}`
}

function paint(): void {
  const sample = clock.value
  if (!sample || status.value !== 'ready')
    return
  const next = timeline.value.stateAt(currentSeconds(sample))
  live = next
  const sign = structural(next)
  if (sign === painted)
    return
  painted = sign
  playhead.value = next
}

function tick(): void {
  paint()
  measure()
  easeShift()
  applyFill()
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

/** Put a row on its target before the fade-in paints, so it does not slide in from the left. */
function placeShift(el: HTMLElement | null, value: number): void {
  const run = runOf(el)
  if (!run)
    return
  run.style.transform = `translate3d(${Math.round(value * 10) / 10}px,0,0)`
}

/**
 * The unlocked card paints its own fill. Read that color immediately, so the
 * words do not sit white-on-white for the length of a screen capture.
 * A locked card stays clear, and the capture is what knows the desktop.
 */
function applyPaintedCard(): void {
  if (!hot.value || locked.value)
    return
  const el = card.value
  if (!el)
    return
  // `--qp-card` is the fill the card declares. The background-color itself is
  // mid-fade for a moment after hover, so reading it would still see clear.
  const parsed = parseCssRgb(getComputedStyle(el).getPropertyValue('--qp-card'))
  if (!parsed)
    return
  tone.value = lyricTone(relativeLuminance(parsed.r, parsed.g, parsed.b), tone.value)
}

function clampProbe(rect: LyricRect): LyricRect | null {
  const x = Math.max(0, rect.x)
  const y = Math.max(0, rect.y)
  const right = Math.min(window.innerWidth, rect.x + rect.width)
  const bottom = Math.min(window.innerHeight, rect.y + rect.height)
  const width = right - x
  const height = bottom - y
  if (width < 2 || height < 2)
    return null
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  }
}

/**
 * Clear pixels on the current row, not the glyphs.
 *
 * A screen capture includes the overlay, so a rect on the words reads the ink
 * and then asks for that same ink. The padding and the gaps beside a short
 * line are the backdrop those words are sitting on.
 */
function collectProbes(): LyricRect[] {
  const anchor = lineEl.value
    ?? dotsEl.value
    ?? card.value?.querySelector('.qp-lyrics-message')
  if (!(anchor instanceof HTMLElement))
    return []
  const box = anchor.getBoundingClientRect()
  if (box.width < 2 || box.height < 2)
    return []
  const raw: LyricRect[] = []
  const run = anchor.querySelector('.qp-lyrics-run')
  if (run instanceof HTMLElement) {
    const text = run.getBoundingClientRect()
    const beside = Math.min(48, text.left - box.left)
    const after = Math.min(48, box.right - text.right)
    if (beside >= 4)
      raw.push({ x: text.left - beside, y: box.top, width: beside, height: box.height })
    if (after >= 4)
      raw.push({ x: text.right, y: box.top, width: after, height: box.height })
  }
  const copy = anchor.closest('.qp-lyrics-copy')
  if (copy instanceof HTMLElement) {
    const host = copy.getBoundingClientRect()
    const gutter = Math.min(18, Math.max(0, box.left - host.left))
    if (gutter >= 4) {
      raw.push({ x: host.left, y: box.top, width: gutter, height: box.height })
      raw.push({ x: box.right, y: box.top, width: gutter, height: box.height })
    }
  }
  if (raw.length === 0) {
    const band = Math.min(4, Math.max(2, box.height * 0.1))
    raw.push({ x: box.left, y: box.top, width: box.width, height: band })
    raw.push({ x: box.left, y: box.bottom - band, width: box.width, height: band })
  }
  const probes: LyricRect[] = []
  for (const rect of raw) {
    const next = clampProbe(rect)
    if (next)
      probes.push(next)
  }
  return probes
}

/** Last probe key, so a still layout does not ask for another capture. */
let probeKey = ''

const bridge = import.meta.client ? window.quickplay?.lyrics : undefined

function publishProbes(force: boolean): void {
  const probes = collectProbes()
  if (probes.length === 0)
    return
  const key = probes.map(item => `${item.x},${item.y},${item.width},${item.height}`).join(';')
  if (!force && key === probeKey)
    return
  probeKey = key
  bridge?.backdrop(probes)
}

watch(frameIndex, () => {
  // Drop the previous line's pan before this line paints, or the new words
  // inherit a shift that belonged to the line that just left. The pre-flush
  // watch runs before the leaving node is patched, so that node keeps the
  // shift it already had while it fades out.
  userUntil = 0
  dragging.value = false
  lineShift.value = 0
  translationShift.value = 0
  shiftTarget = 0
  translationTarget = 0
  void nextTick(() => {
    measure()
    lineShift.value = shiftTarget
    translationShift.value = translationTarget
    placeShift(lineEl.value, shiftTarget)
    placeShift(translationEl.value, translationTarget)
    applyFill()
    publishProbes(true)
  })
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
    publishProbes(true)
  })
})

watch([hot, locked], () => {
  applyPaintedCard()
  publishProbes(true)
}, { flush: 'post' })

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
  void nextTick(() => publishProbes(true))
})

const offHidden = bridge?.onHidden(() => {
  hot.value = false
  departure()
})

const offHover = bridge?.onHover((value) => {
  hot.value = value
})

const offInk = bridge?.onInk((luminance) => {
  tone.value = lyricTone(luminance, tone.value)
})

let probeObserver: ResizeObserver | undefined

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  const el = card.value
  if (el) {
    gsap.set(el, motionReduced() ? { autoAlpha: 1 } : { autoAlpha: 0, y: 8, scale: 0.96 })
    probeObserver = new ResizeObserver(() => publishProbes(false))
    probeObserver.observe(el)
  }
  frame = requestAnimationFrame(tick)
  void nextTick(() => publishProbes(true))
  bridge?.ready()
})

onScopeDispose(() => {
  offState?.()
  offClock?.()
  offShown?.()
  offHidden?.()
  offHover?.()
  offInk?.()
  probeObserver?.disconnect()
  if (!import.meta.client)
    return
  window.removeEventListener('keydown', onKey, true)
  cancelAnimationFrame(frame)
  stopDots()
  if (card.value)
    gsap.killTweensOf(card.value)
})
</script>

<template>
  <div class="qp-lyrics-stage">
    <article
      ref="card"
      class="qp-lyrics-card"
      :class="{ 'is-locked': locked, 'is-hot': hot }"
      :style="inkVars"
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
        <div
          ref="viewportEl"
          class="qp-lyrics-viewport"
          :class="{ 'is-overflow': overflow, 'is-dragging': dragging }"
          @pointerdown="onPanDown"
          @pointermove="onPanMove"
          @pointerup="onPanUp"
          @pointercancel="onPanUp"
          @wheel="onWheel"
        >
          <div class="qp-lyrics-hero">
            <Transition name="qp-lyrics-swap">
              <div
                v-if="mode === 'line'"
                :key="frameIndex"
                class="qp-lyrics-block"
              >
                <p ref="lineEl" class="qp-lyrics-line">
                  <span class="qp-lyrics-run" :style="runStyle(lineShift)">
                    <span
                      v-for="(token, index) in tokens"
                      :key="`${frameIndex}-${index}`"
                      class="qp-lyrics-token"
                      :class="hasGap(index) ? 'has-gap' : ''"
                    >{{ token.text }}</span>
                  </span>
                </p>
                <p v-if="translation" ref="translationEl" class="qp-lyrics-translation">
                  <span class="qp-lyrics-run" :style="runStyle(translationShift)">{{ translation }}</span>
                </p>
              </div>
              <div
                v-else-if="mode === 'dots'"
                key="dots"
                ref="dotsEl"
                class="qp-lyrics-dots"
                aria-hidden="true"
              >
                <span /><span /><span />
              </div>
              <p v-else key="message" class="qp-lyrics-message">
                {{ message }}
              </p>
            </Transition>
          </div>
        </div>
      </div>

      <p class="qp-lyrics-sr" aria-live="polite">
        {{ spoken }}
      </p>
    </article>
  </div>
</template>
