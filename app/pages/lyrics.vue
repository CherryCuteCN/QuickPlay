<script setup lang="ts">
import gsap from 'gsap'
import {
  glyphsOf,
  timelineFromLyrics,
  type LyricGlyph,
  type LyricPlayhead,
  type LyricSourceLine,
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
const viewportEl = ref<HTMLElement | null>(null)
const heroEl = ref<HTMLElement | null>(null)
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

/**
 * Every token cut into the pieces motion moves through.
 *
 * Computed here rather than inside the frame loop because it only changes when
 * the line does. One glyph for a Han character, one per letter for a Latin word,
 * so a uniform walk covers both without the view branching on language — and
 * because the sweep advances by pixels, a wide character is crossed more slowly
 * than a narrow letter without any counting at all.
 */
const glyphs = computed(() => tokens.value.map(token => glyphsOf(token)))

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
/**
 * The playhead in seconds, written by `paint` each frame.
 *
 * The bloom needs a continuous time, and re-deriving it inside the tick would
 * mean calling `currentSeconds` twice per frame from two different `Date.now()`
 * reads — two slightly different instants feeding the fill and the glow, which
 * is exactly the kind of sub-frame drift this file already avoids elsewhere.
 */
let now = 0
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

/**
 * The sung point, measured along the row rather than the card.
 *
 * Read from the layout cache rather than from the DOM: the boxes were measured
 * when the line was laid out, and transforms never change them — the breath
 * floats the hero and the follow slides the run, but `offsetLeft` geometry is
 * layout, so the cached numbers stay true for the line's whole life. Reading
 * them here keeps this frame-loop function free of layout reads entirely.
 */
function sungAnchor(): number {
  const head = live
  if (head.token < 0)
    return 0
  const token = tokenBoxes[head.token]
  if (!token)
    return 0
  const into = head.revealing ? head.progress : 1
  return token.left + token.width * into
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
  shiftTarget = contentShift(lineRun.scrollWidth, line.clientWidth, sungAnchor())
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

/**
 * Lays the line out in pixels: the row's width, and every token's and glyph's
 * offset inside it.
 *
 * Cached in JS rather than read from the DOM each frame. `offsetLeft` forces a
 * layout, and the frame loop both reads and writes styles — measuring twelve
 * times a frame for nine letters is how a smooth sweep turns into a stutter. The
 * boxes only change when the words do, or when the type size does, so they are
 * measured at exactly those two moments and read from the cache in between.
 *
 * `offsetLeft`/`offsetWidth` rather than client rects: the breath floats the
 * hero and the line change scales the block, and a rect is measured *through*
 * those transforms. Layout metrics ignore them.
 */
interface Box {
  left: number
  width: number
}

const tokenBoxes: Box[] = []
const glyphBoxes: Box[] = []

/**
 * The glyph elements themselves, cached with the boxes.
 *
 * `applyLine` runs every animation frame, and a `querySelectorAll` over the row
 * every frame is work the line only needs done once: the nodes change when the
 * words do, which is exactly when this cache is rebuilt.
 */
const glyphNodes: HTMLElement[] = []

/**
 * Each glyph's rise as last written, smoothed per glyph.
 *
 * The arc's target is a pure function of the sweep, but writing it raw made the
 * line shimmer: any frame-to-frame noise in the target landed directly on the
 * transform. So every glyph chases its target on its own spring — quick up,
 * slow down. That asymmetry is also the stretch: the wave's trailing edge
 * relaxes more slowly than its leading edge rises, so the curve reads as
 * pulled along by the voice rather than as a rigid hump sliding across the
 * line. Parallel to `glyphBoxes`, reset with it.
 */
const glyphRises: number[] = []

/**
 * Each glyph's transform as last written, in painted units.
 *
 * The write is quantised before it reaches the DOM: the lift snaps to a half
 * pixel and the swell to a two-thousandth, and nothing is written while a
 * glyph sits between grid points. Text moving by a fraction of a pixel every
 * frame is re-rasterised at a new sub-pixel offset every frame, and that
 * crawling edge is what reads as vibration; a glyph that only moves in crisp
 * half-pixel steps stays sharp while it travels.
 */
const glyphPaints: Array<{ y: number, scale: number }> = []

function layoutGlyphs(run: HTMLElement): void {
  tokenBoxes.length = 0
  glyphBoxes.length = 0
  glyphRises.length = 0
  glyphNodes.length = 0
  glyphPaints.length = 0
  for (const node of run.querySelectorAll<HTMLElement>('.qp-lyrics-token'))
    tokenBoxes.push({ left: node.offsetLeft - run.offsetLeft, width: node.offsetWidth })
  for (const node of run.querySelectorAll<HTMLElement>('.qp-lyrics-glyph')) {
    glyphBoxes.push({ left: node.offsetLeft - run.offsetLeft, width: node.offsetWidth })
    glyphRises.push(0)
    glyphNodes.push(node)
    glyphPaints.push({ y: 0, scale: 1 })
    // The trackers start at rest, so the DOM must too — a stale inline
    // transform from before a font change would otherwise survive untouched.
    node.style.transform = ''
  }
  // Boxes moved, so the wave's position is stale: re-seed it on the next frame
  // rather than gliding from coordinates that belong to the old layout.
  arcSweep = Number.NaN
}

/**
 * Where the voice currently is along the row, in pixels.
 *
 * The current token's window is walked by `progress`, so the boundary crosses
 * each word at a constant px/second — and because the letters inside a word are
 * laid out proportionally, it crosses a wide letter slower than a narrow one for
 * free. That is the whole "advance by width, not by count" requirement: there is
 * no per-language arithmetic anywhere, only a pixel position.
 */
function sweepAt(head: LyricPlayhead): number {
  const token = tokenBoxes[head.token]
  if (!token)
    return 0
  const into = head.revealing ? head.progress : 1
  return token.left + token.width * into
}

/**
 * How far one glyph sits up the arc, 0..1, from where the voice is.
 *
 * A raised cosine centred on the sweep, then sharpened. The raw cosine is too
 * flat-topped — the peak glyph and its two neighbours all sit near 1, and a row
 * of letters at the same height reads as a ledge, not a curve. Raising it to a
 * power keeps 0 and 1 where they are and pulls everything between down, so the
 * peak stands out and the shoulders fall away visibly. That difference in
 * height from glyph to glyph *is* the arc; a uniform plateau is not.
 *
 * `radius` is in pixels, converted from em by the caller, so a wide Han
 * character and a narrow `i` sit inside the same arc. The distance is measured
 * to each glyph's centre rather than its left edge, or every letter would be
 * half a step behind the one before it.
 */
function arcAt(sweep: number, box: Box, radius: number): number {
  const distance = Math.abs(box.left + box.width / 2 - sweep)
  if (distance >= radius)
    return 0
  const curve = 0.5 + 0.5 * Math.cos((distance / radius) * Math.PI)
  return curve ** 1.7
}

/**
 * The peak of the arc, in syllable-weights.
 *
 * Not a constant and not binary: it follows the weight of the word being sung,
 * so a held vowel lifts higher and a staccato consonant barely leans. The two
 * rates are deliberately slow and asymmetric — a fast up-rate makes the height
 * pump once per word as the target jumps between weights, which is the shiver
 * this is avoiding; a slow down-rate lets the phrase settle instead of cutting.
 */
let peakHeight = 0

/**
 * Half-width of the arc, in em of the lyric type.
 *
 * Narrow on purpose: wide enough that the letters inside one Latin word share a
 * slope, narrow enough that a Han character is clearly the peak and its
 * neighbours are clearly not. Wider than this and the top of the wave flattens
 * into the ledge the sharpening is trying to avoid.
 */
const ARC_RADIUS_EM = 1.3

/**
 * The sweep the arc rides, which trails the gradient's by a frame or two.
 *
 * The gradient's boundary is exact, because it marks where the note was struck.
 * The arc cannot be exact across a word gap: the boundary jumps from the end of
 * one word to the start of the next, and a wave that jumps that far in a single
 * frame is shoved along rather than travelling. Gliding it costs nothing on the
 * voice — a gap is silence — and is the difference between a wave and a stutter
 * once per word. `NaN` means "not seeded yet", so a new line starts its arc at
 * the point being sung instead of gliding in from the previous line's end.
 */
let arcSweep = Number.NaN

/**
 * Write the sweep, the soft edge, and the arc onto the line.
 *
 * The gradient is the animation. Routing it through Vue stepped it, because the
 * playhead was only published a hundred times per token — and the boundary is
 * one pixel position along the row, so the whole line costs one read of the
 * playhead rather than one per glyph.
 *
 * The position is converted to a percentage *inside each glyph* before it is
 * written, because that is the box the gradient is clipped to. See the
 * `.qp-lyrics-line .qp-lyrics-glyph` rule for why the clip cannot live on the
 * row: a scaled descendant inside an ancestor's `background-clip: text` is
 * painted twice.
 *
 * The soft edge matters as much as the position. A feather is only applied to
 * the one glyph the boundary is actually crossing; a glyph wholly behind it is
 * solid sung and one wholly ahead is solid rest. Feathering every glyph would
 * give every letter a fading right edge, which reads as a row of separate
 * highlights instead of one line being filled.
 *
 * The arc is written as an inline transform, quantised to the pixel grid — the
 * one thing that cannot be a custom property fed through `calc()`, because a
 * sub-pixel value changing every frame re-rasterises the glyph's edge every
 * frame and that crawling edge reads as vibration. It rides the sweep rather
 * than a "current glyph" because that is what the ear does: the syllable being
 * sung leans forward while the phrase either side is already leaning, and the
 * hand-off between them is a curve rather than a click.
 */
function applyLine(): void {
  const run = runOf(lineEl.value)
  if (!run || mode.value !== 'line') {
    arcSweep = Number.NaN
    peakHeight = 0
    return
  }
  const head = live
  const sweep = sweepAt(head)
  // Two lags, deliberately different. The sweep glides across a word gap at a
  // long time constant because a gap is silence and the wave should travel it,
  // not jump it. The peak *height* rides the current word's weight on a slower
  // one still, so the wave's size changes like a phrase swelling, not like a
  // meter twitching once per word.
  arcSweep = Number.isNaN(arcSweep) ? sweep : arcSweep + (sweep - arcSweep) * 0.3
  if (Math.abs(sweep - arcSweep) < 0.15)
    arcSweep = sweep
  const currentToken = head.token >= 0 ? head.frame?.tokens[head.token] : undefined
  const weight = currentToken ? Math.max(0.7, Math.min(3, currentToken.weight)) : 0.7
  const targetHeight = head.phase === 'revealing' && head.token >= 0 && !motionReduced() ? weight : 0
  peakHeight += (targetHeight - peakHeight) * (targetHeight > peakHeight ? 0.18 : 0.05)
  if (Math.abs(targetHeight - peakHeight) < 0.01)
    peakHeight = targetHeight
  const em = fontSize.value || LYRIC_FONT_DEFAULT
  const radius = ARC_RADIUS_EM * em
  for (let index = 0; index < glyphNodes.length; index += 1) {
    const box = glyphBoxes[index]
    const node = glyphNodes[index]
    if (!box || !node)
      continue
    const fill = glyphFill(sweep, box)
    setVar(node, '--qp-fill', fill.fill)
    setVar(node, '--qp-feather', fill.feather)
    // The spring is the smoothing. The target can twitch — the sweep stutters
    // by a fraction of a pixel whenever the clock is re-sampled — and a raw
    // write passed that straight to the transform. A per-glyph chase absorbs
    // it, and the fast-up/slow-down pair is what stretches the wave's tail.
    const target = arcAt(arcSweep, box, radius) * peakHeight
    const current = glyphRises[index] ?? 0
    let next = current + (target - current) * (target > current ? 0.32 : 0.16)
    if (Math.abs(target - next) < 0.002)
      next = target
    glyphRises[index] = next
    // Quantised onto the pixel grid before it reaches the DOM, and not written
    // at all while it sits between grid points — see `glyphPaints` for why a
    // sub-pixel write per frame reads as vibration rather than as motion.
    const y = Math.round(next * -0.08 * em * 2) / 2
    const scale = Math.round((1 + next * 0.038) * 500) / 500
    const painted = glyphPaints[index]!
    if (y !== painted.y || scale !== painted.scale) {
      node.style.transform = y === 0 && scale === 1 ? '' : `translateY(${y}px) scale(${scale})`
      painted.y = y
      painted.scale = scale
    }
  }
}

/** How far the sweep has crossed one glyph, and how soft its edge should be. */
function glyphFill(sweep: number, box: Box): { fill: string, feather: string } {
  if (box.width <= 0)
    return { fill: sweep >= box.left ? '100%' : '0%', feather: '0px' }
  if (sweep >= box.left + box.width)
    return { fill: '100%', feather: '0px' }
  if (sweep <= box.left)
    return { fill: '0%', feather: '0px' }
  const percent = ((sweep - box.left) / box.width) * 100
  // The feather is expressed in the same percentages the boundary is, so it
  // scales with the glyph: `FEATHER_PX` of travel either side of the edge
  // becomes a proportion of this glyph's width. A fixed em would be huge on a
  // narrow `i` and tiny on a wide Han character.
  const feather = Math.min(50, (FEATHER_PX / box.width) * 100)
  return { fill: `${Math.round(percent * 10) / 10}%`, feather: `${Math.round(feather * 10) / 10}%` }
}

/**
 * Half-width of the soft edge, in the glyph's own pixels.
 *
 * Small on purpose: this is the difference between a wipe and a moving band of
 * light. The face is 600-weight at lyric size, so a couple of pixels already
 * reads as a gradient, and anything wider starts to look like the word is
 * glowing rather than being sung.
 */
const FEATHER_PX = 3

/**
 * What the line looks like at this instant of the voice, 0..1 each.
 *
 * Apple's lyric view never leaves the current line flat, but it is never busy
 * either: the words do the moving, and the whole line only *breathes* under
 * them — a slow rise and fall, far slower than the syllables going by.
 *
 * That slowness is the whole design. Driving the bloom from each token's
 * progress looks right on a ballad and strobes on anything faster: a chorus
 * lands two words a second, and a pulse per word becomes a flicker at exactly
 * the frequency the eye is most sensitive to. So the breath runs off the
 * song's clock instead, at a period of a few seconds, and stays legible at any
 * tempo because it never resets when a word lands.
 *
 * The two numbers are kept apart rather than derived from one another: the
 * travel is a transform that should go back to zero when the line settles, and
 * the light should not.
 */
interface Breath {
  /** How much of the white bloom is on, 0..1. */
  glow: number
  /** How far the line is floating above its own baseline, 0..1. */
  lift: number
}

/**
 * One breath, in seconds.
 *
 * Slow on purpose — 3.6s is about two relaxed breaths a lyric line, and it is
 * far enough from any singing tempo that it reads as the card being alive
 * rather than as the card reacting to a beat.
 */
const BREATH_PERIOD = 3.6
const NO_BREATH: Breath = { glow: 0, lift: 0 }

function breath(head: LyricPlayhead, seconds: number): Breath {
  if (!head.frame)
    return NO_BREATH
  // A cosine on the song's own clock, not on the line's. Tying it to the line
  // would restart the breath at every line change — the line would jump to the
  // bottom of a new cycle the moment it appears, which reads as a hiccup right
  // where the listener is looking. One continuous wave across the whole track
  // means the card simply keeps breathing while its words change.
  const wave = 0.5 - 0.5 * Math.cos((seconds / BREATH_PERIOD) * Math.PI * 2)
  if (head.phase === 'revealing')
    return { glow: 0.36 + 0.3 * wave, lift: wave }
  if (head.phase === 'holding') {
    // The words are done and the band is holding the note. The breath does not
    // stop — a line that freezes the instant it finishes looks switched off —
    // it just gets quieter and shorter, so the finished line sits there calmly
    // while the card is still alive under it.
    return { glow: 0.3 + 0.16 * wave, lift: wave * 0.45 }
  }
  return NO_BREATH
}

/**
 * Both values as last written, so a filter or a translate is only rewritten when
 * the number actually moved. `-1` forces the first write.
 */
let glowNow = -1
let liftNow = -1

function applyBeat(): void {
  const hero = heroEl.value
  if (!hero)
    return
  const active = mode.value === 'line' && !motionReduced()
  const want = active ? breath(live, now) : NO_BREATH
  // First frame: start where the voice is instead of riding up from a stand-in.
  if (glowNow < 0) {
    glowNow = want.glow
    liftNow = want.lift
  }
  // Damped, but on a short time constant — it only smooths the seam where a
  // line arrives or leaves, it does not shape the wave, because the wave is
  // already a slow cosine that the eye reads as breathing. Damping the wave
  // itself is what turns a rise and fall into a lag.
  glowNow += (want.glow - glowNow) * 0.12
  liftNow += (want.lift - liftNow) * 0.12
  if (Math.abs(want.glow - glowNow) < 0.003)
    glowNow = want.glow
  if (Math.abs(want.lift - liftNow) < 0.003)
    liftNow = want.lift

  // Travel, not scale: the line floats on its baseline by a hair. Scaling type
  // resamples the glyphs and softens them on every breath, and this runs for as
  // long as the line is on screen — the one thing that must not happen is the
  // letterforms being redrawn slightly differently twice a second. The
  // independent `translate` property is used rather than `transform` so it
  // cannot collide with the line-change animation the transition owns.
  //
  // The travel is sub-pixel at the small end of the type range on purpose: a
  // lyric card that visibly bobs is distracting, while one that has to be
  // caught out of the corner of the eye reads as alive.
  const float = liftNow > 0.004 ? `0 ${(-0.055 * liftNow).toFixed(4)}em` : ''
  if (hero.style.translate !== float)
    hero.style.translate = float

  writeGlow(hero, glowNow * 0.38)
}

/**
 * The bloom's alpha as last written, in 1/64ths.
 *
 * A filter rebuilds its layer whenever it changes, so the value is quantised —
 * but finely: 64ths of the peak is about a 1% alpha step, which lands below what
 * the eye can resolve on an edge this soft while still collapsing the sixty
 * writes a second down to a handful. `-1` forces the first write.
 */
let glowStep = -1

function writeGlow(hero: HTMLElement, alpha: number): void {
  const step = Math.round(alpha * 64)
  if (step === glowStep)
    return
  glowStep = step
  // Written as the alpha it will be used as. A `calc()` inside a colour's alpha
  // is where a browser that does not parse it drops the whole declaration, and
  // the legibility shadow lives in the same `filter` list.
  setVar(hero, '--qp-glow', (step / 64).toFixed(3))
}

function setVar(el: HTMLElement, name: string, value: string): void {
  if (el.style.getPropertyValue(name) !== value)
    el.style.setProperty(name, value)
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
  now = currentSeconds(sample)
  const next = timeline.value.stateAt(now)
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
  applyLine()
  applyBeat()
  frame = requestAnimationFrame(tick)
}

async function loadSheet(sample: LyricClock): Promise<void> {
  const current = ++ticket
  status.value = 'loading'
  // Asked by provider id rather than through a per-platform bridge: the overlay
  // knows which song is playing, and nothing about which platform serves it.
  const fetchSheet = window.quickplay?.lyric?.sheet
  const sheet = fetchSheet ? await fetchSheet(sample.provider, sample.id).catch(() => null) : null
  if (current !== ticket)
    return
  if (!clock.value || clock.value.id !== sample.id || clock.value.provider !== sample.provider)
    return
  if (!sheet) {
    lines.value = []
    status.value = 'failed'
    return
  }
  lines.value = sheet.lines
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
  // Every glyph offset is a layout measurement, so they all change with the type
  // size. Re-measuring after the patch is the same point the line change does
  // it, and cheaper than watching the row for the rest of the track's life.
  void nextTick(() => {
    const run = runOf(lineEl.value)
    if (run)
      layoutGlyphs(run)
  })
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

const bridge = import.meta.client ? window.quickplay?.lyrics : undefined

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
  // A new line starts its arc at the point being sung. Carrying the previous
  // line's arc position over would glide the wave in from wherever the old line
  // ended, which is a different length and a different set of glyphs.
  arcSweep = Number.NaN
  void nextTick(() => {
    measure()
    lineShift.value = shiftTarget
    translationShift.value = translationTarget
    placeShift(lineEl.value, shiftTarget)
    placeShift(translationEl.value, translationTarget)
    // The glyph offsets are measured once, after the new line is on screen: the
    // sweep reads them every frame, but they only change when the words do.
    const run = runOf(lineEl.value)
    if (run)
      layoutGlyphs(run)
    applyLine()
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
  })
})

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
          <div ref="heroEl" class="qp-lyrics-hero">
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
                    >
                      <span
                        v-for="(glyph, place) in glyphs[index]"
                        :key="`${frameIndex}-${index}-${place}`"
                        class="qp-lyrics-glyph"
                      >{{ glyph.text }}</span>
                    </span>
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
