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

/**
 * The two rows' horizontal offsets, in pixels. Positive centres a short row.
 *
 * Plain numbers, not refs. They are rewritten on every animation frame, and a
 * ref write for a number nobody else renders reconciles the line's whole
 * subtree sixty times a second to move one transform. The rows are written
 * directly instead — see `writeRun`.
 */
let lineShift = 0
let translationShift = 0
/** True when either row is wider than the card, which is when a drag pans text. */
const overflow = ref(false)
const dragging = ref(false)

/**
 * The two rows, and the four widths the follow is computed from.
 *
 * All of it is layout, and layout only changes when the words, the type size,
 * or the card does — so it is measured at exactly those moments and read from
 * the cache in between. `scrollWidth`/`clientWidth` on every frame is a
 * forced synchronous layout every frame, which is what made a long line drag
 * the whole card down to the frame budget.
 */
let lineRun: HTMLElement | null = null
let transRun: HTMLElement | null = null
let lineRunWidth = 0
let lineViewWidth = 0
let transRunWidth = 0
let transViewWidth = 0
/** Offsets as last written to the DOM, so a sub-pixel chase is not a style write. */
let lineWritten = Number.NaN
let transWritten = Number.NaN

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
/**
 * How long the frame just painted took, in seconds, clamped to a plausible
 * range.
 *
 * Every eased value in this file is integrated against it rather than stepped
 * by a fixed fraction: a "× 0.22 per frame" filter is a different time constant
 * on a 120 Hz panel than on a 60 Hz one, and that mismatch is why the same
 * animation looked crisp on one display and syrupy on another. A resumed tab or
 * a long task can report a multi-second gap, so the step is capped — feeding a
 * stall to a spring as a single jump is worse than simply not animating it.
 */
let frameDt = 1 / 60
/** Timestamp of the last painted frame, in the animation frame's own clock. */
let frameAt = 0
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
 *
 * It is the *fill* sweep, not the voice's raw one. The raw sweep teleports
 * across a word's margin at every boundary — nine pixels — and a follow chasing
 * that spends a fifth of a second falling into each jump, which is the small
 * hitch on every word. `fillSweep` is the same number after the gap glide has
 * already repaired those crossings, so the pan tracks one continuous position.
 * That does mean the anchor is read after the sweep is advanced, which is why
 * `tick` runs the sweep before the follow.
 *
 * `NaN` is a real state here, not an error: a new line clears the sweep so it
 * re-seeds at the point being sung instead of gliding in from the last line's
 * end. Callers must treat it as "not seeded yet" — feeding it into the pan
 * poisons the spring with `NaN`, which never recovers, and the row then stops
 * sliding for the whole line. That is exactly the failure this guard prevents.
 */
function sungAnchor(): number {
  return Number.isNaN(fillSweep) ? 0 : fillSweep
}

/**
 * Measure the rows: their widths, the card's, and the glyph offsets.
 *
 * Called only when the *layout* can have changed — a new line, a type-size
 * step, a resize — never from the frame loop. `scrollWidth`, `clientWidth` and
 * `offsetLeft` are all forced synchronous layout: reading them every frame
 * makes the browser re-lay the row before it can paint, and on a line long
 * enough to pan that alone was enough to miss the frame budget. The targets are
 * derived from this cache by {@link follow} instead.
 */
function measure(): void {
  const line = lineEl.value
  const trans = translationEl.value
  lineRun = runOf(line)
  transRun = runOf(trans)
  lineRunWidth = lineRun?.scrollWidth ?? 0
  lineViewWidth = line?.clientWidth ?? 0
  transRunWidth = transRun?.scrollWidth ?? 0
  transViewWidth = trans?.clientWidth ?? 0
  const lineWide = !!line && !!lineRun && lineRunWidth > lineViewWidth + 1
  const transWide = !!trans && !!transRun && transRunWidth > transViewWidth + 1
  overflow.value = mode.value === 'line' && (lineWide || transWide)
  // Only re-lay the glyph cache when the *words* or the *type size* changed.
  //
  // `layoutGlyphs` rewrites every glyph's inline transform and clears its halo,
  // and it is called from `measure` — which a ResizeObserver invokes. Clearing
  // those transforms changes what the element paints, the observer reports the
  // card as resized, `measure` runs again, and the two chase each other for as
  // long as the line is on screen. That loop is invisible in the numbers (each
  // cycle writes the same values back) but it is a reflow and a full style
  // recalculation per cycle, and what the eye sees of it is the line's glyphs
  // twitching. The cache only has to be rebuilt when its *inputs* changed.
  if (lineRun && glyphLayoutKey !== lineRun.textContent + '|' + lineRunWidth)
    layoutGlyphs(lineRun)
}

/**
 * What the last glyph layout was built from: the row's text and its width.
 *
 * The text catches a new line; the width catches a type-size step, because the
 * same words set larger are a different layout with different offsets. Anything
 * else that changed is not a reason to throw the cache away — and throwing it
 * away is what made the resize observer and the glyph writer fight.
 */
let glyphLayoutKey = ''

/**
 * Where the rows should be right now, from the cache and the playhead alone.
 *
 * A short row is centred. A long one slides so the syllable being sung stays
 * just left of centre and the rest of the line is waiting ahead of it. A drag
 * or a horizontal wheel holds that follow off briefly.
 *
 * Split from {@link measure} so the frame loop only does arithmetic: no
 * `scrollWidth`, no `offsetLeft`, no reflow. That is the difference between a
 * follow that tracks the voice continuously and one that visibly hitches
 * whenever the compositor and the layout engine argue over the same frame.
 */
function follow(): void {
  if (dragging.value || Date.now() < userUntil)
    return
  if (!lineRun || mode.value !== 'line') {
    shiftTarget = 0
    translationTarget = 0
    return
  }
  // A line whose sweep has not been seeded yet — the frame after the line
  // changed — has no position to follow. Leaving the targets at their previous
  // value is correct: they were already placed from the measured layout by the
  // line-change watcher, and the first real sweep arrives on the next frame.
  // Computing a target from a stand-in would move the row to a place the voice
  // is not, and a `NaN` would freeze it for the rest of the line.
  if (Number.isNaN(fillSweep))
    return
  shiftTarget = contentShift(lineRunWidth, lineViewWidth, sungAnchor())
  // A finished line reveals its own end.
  //
  // The sweep only ever reaches the *end of the last token*, which is the right
  // place for the fill — nothing past the final word is sung. But the pan has
  // to show that word, and a word can straddle the card's right edge: with the
  // pan anchored a third of the way in, the last few characters of a long line
  // sit outside the clip until the row travels the final stretch. So once the
  // line stops revealing, the anchor is carried to the row's end, which lets
  // the follow reach its own floor and bring the last word fully into view.
  //
  // `holding` is the state a line sits in after its words are done, and `dots`
  // means it is gone — both mean there is nothing left to sing, so the end of
  // the row is what should be legible. During `revealing` the anchor stays on
  // the voice, which is what keeps the sung syllable under the eye.
  if (live.phase !== 'revealing' && live.frame)
    shiftTarget = contentShift(lineRunWidth, lineViewWidth, lineRunWidth)
  if (!transRun) {
    translationTarget = 0
    return
  }
  // The gloss rides the same swept position, mapped onto its own width.
  //
  // It used to count tokens (`index + progress` over the token total), which is
  // a step function: every word boundary moved it by a whole token's share in a
  // single frame, and the last word jumped it to the end. The sweep is already a
  // continuous fraction of the row, so the gloss follows the voice at the same
  // rate the lyric does — including the extra beat the longer line needs to
  // catch up when the two do not have the same number of words.
  //
  // Once the line stops revealing the gloss goes to its own end, for the same
  // reason the lyric row does: a finished line is meant to be read, and the
  // tail of a translation is exactly what a fixed anchor would leave clipped.
  const sung = live.phase !== 'revealing'
  const along = sung ? 1 : lineRunWidth > 0 ? Math.min(1, Math.max(0, fillSweep / lineRunWidth)) : 0
  translationTarget = contentShift(transRunWidth, transViewWidth, transRunWidth * along)
}

/**
 * A row's travel as a critically damped spring, integrated against real time.
 *
 * The old chase was `current + (target - current) * 0.22` once per frame, which
 * is the same filter at 60 Hz and at 120 Hz only by luck: its time constant is
 * "per frame", so the follow ran twice as fast on a 120 Hz display and, worse,
 * moved by whatever fraction of a pixel the frame landed on. A 0.22 step is
 * also visibly exponential — the row leaps, then creeps — and a leap of a
 * couple of pixels per frame is exactly what reads as stepping rather than
 * gliding.
 *
 * So the value is a spring: velocity carries it, the rate is in seconds rather
 * than frames, and the stiffness is chosen so the row reaches the voice in
 * about a fifth of a second without overshooting it. Damping slightly under 1
 * leaves the faintest settle instead of a hard stop, which is what makes a
 * syllable crossing the card feel tracked rather than snapped.
 */
interface Spring {
  x: number
  v: number
}

/**
 * The follow spring: stiffness and damping.
 *
 * 3.1 Hz is about 200ms to the voice — fast enough that the syllable being sung
 * stays where the eye expects it, slow enough that it glides instead of snapping.
 *
 * Damping is now critical (1.0) rather than 0.92. The under-damp was meant to
 * give the follow a little life, but a follow is *continuously* moving: its
 * target walks across the row for the whole line, so any overshoot does not
 * settle once, it oscillates against a moving target for the entire phrase. At
 * 0.92 that showed up as a faint wobble layered on the pan — subtle, but it is
 * exactly the kind of motion the eye reads as "the text is shaking". Critical
 * damping removes the overshoot and leaves the same response time.
 */
const SPRING_HZ = 3.1
const SPRING_ZETA = 1
const lineSpring: Spring = { x: 0, v: 0 }
const transSpring: Spring = { x: 0, v: 0 }

/**
 * Advance one spring by `dt` seconds toward `target`.
 *
 * Sub-stepped at 240 Hz: a spring integrated with one Euler step per frame
 * goes unstable when a frame is dropped, and a dropped frame is exactly when
 * the display most needs the motion to stay smooth.
 */
function stepSpring(spring: Spring, target: number, dt: number): number {
  // A non-finite target or state is not recoverable by integration — `NaN`
  // propagates through every subsequent step, and a spring that is `NaN` never
  // moves again. That is not a hypothetical: the pan's target derives from the
  // sweep, and the sweep is deliberately `NaN` between lines while it re-seeds.
  // Recovering here means a single bad frame parks the row instead of freezing
  // it for the rest of the song.
  if (!Number.isFinite(target) || !Number.isFinite(spring.x) || !Number.isFinite(spring.v)) {
    if (!Number.isFinite(target))
      return spring.x
    spring.x = Number.isFinite(spring.x) ? spring.x : 0
    spring.v = 0
  }
  const omega = SPRING_HZ * Math.PI * 2
  const stiffness = omega * omega
  const damping = 2 * SPRING_ZETA * omega
  const steps = Math.min(6, Math.max(1, Math.ceil(dt / (1 / 240))))
  const h = dt / steps
  for (let index = 0; index < steps; index += 1) {
    spring.v += ((target - spring.x) * stiffness - spring.v * damping) * h
    spring.x += spring.v * h
  }
  // Rest is entered deliberately: a spring asymptote never quite arrives, and
  // a row that keeps writing a hundredth of a pixel forever keeps a compositor
  // layer alive for nothing.
  if (Math.abs(target - spring.x) < 0.02 && Math.abs(spring.v) < 0.5) {
    spring.x = target
    spring.v = 0
  }
  return spring.x
}

function easeShift(): void {
  if (dragging.value || motionReduced()) {
    lineSpring.x = shiftTarget
    lineSpring.v = 0
    transSpring.x = translationTarget
    transSpring.v = 0
  }
  else {
    stepSpring(lineSpring, shiftTarget, frameDt)
    stepSpring(transSpring, translationTarget, frameDt)
  }
  lineShift = lineSpring.x
  translationShift = transSpring.x
  // Quantised to a tenth before it is written: below that the browser re-rounds
  // it anyway, and a translate that changes every frame by a hundredth of a
  // pixel re-lays the row's text on the GPU for no visible gain.
  writeRun(lineRun, lineShift, 'line')
  writeRun(transRun, translationShift, 'trans')
}

/**
 * Put one row on its offset, and on nothing else.
 *
 * Written straight to the element rather than through a `:style` binding: the
 * offset is recomputed sixty times a second and never read by anything but the
 * compositor, so routing it through Vue means a whole-subtree patch per frame
 * to move one transform. The old inline style is cleared only when the row
 * settles at exactly zero.
 */
function writeRun(run: HTMLElement | null, value: number, which: 'line' | 'trans'): void {
  if (!run)
    return
  const last = which === 'line' ? lineWritten : transWritten
  if (value === last)
    return
  if (which === 'line')
    lineWritten = value
  else
    transWritten = value
  run.style.transform = value === 0 ? '' : `translate3d(${Math.round(value * 10) / 10}px,0,0)`
}

/** Forget what the rows were last written to, so the next write lands. */
function resetRunWrite(): void {
  lineWritten = Number.NaN
  transWritten = Number.NaN
}

/** A row that already fits stays centred; only the overflowing row takes the delta. */
function clampShift(base: number, delta: number, view: number, content: number): number {
  if (content <= view + 1)
    return (view - content) / 2
  const min = view - content
  return Math.min(0, Math.max(min, base + delta))
}

function shiftBy(baseLine: number, baseTrans: number, delta: number): void {
  if (lineRun && lineViewWidth > 0) {
    const next = clampShift(baseLine, delta, lineViewWidth, lineRunWidth)
    lineSpring.x = next
    lineSpring.v = 0
    lineShift = next
    shiftTarget = next
    writeRun(lineRun, next, 'line')
  }
  if (transRun && transViewWidth > 0) {
    const next = clampShift(baseTrans, delta, transViewWidth, transRunWidth)
    transSpring.x = next
    transSpring.v = 0
    translationShift = next
    translationTarget = next
    writeRun(transRun, next, 'trans')
  }
  userUntil = Date.now() + PAN_HOLD_MS
}

function onPanDown(event: PointerEvent): void {
  if (!overflow.value || event.button !== 0)
    return
  dragging.value = true
  dragOriginX = event.clientX
  dragOriginLine = lineShift
  dragOriginTrans = translationShift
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
  shiftBy(lineShift, translationShift, -delta)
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
 * transform. So every glyph carries its own spring — see {@link stepGlyph}.
 * Parallel to `glyphBoxes`, reset with it.
 */
const glyphRises: number[] = []
/** Each glyph's velocity, in units per second, so its spring can carry momentum. */
const glyphSpeeds: number[] = []

/**
 * Each glyph's transform as last written, in painted units.
 *
 * The write is quantised before it reaches the DOM: the lift snaps to a
 * quarter pixel and the swell to a two-thousandth, and nothing is written while
 * a glyph sits between grid points. Text moving by a fraction of a pixel every
 * frame is re-rasterised at a new sub-pixel offset every frame, and that
 * crawling edge is what reads as vibration; a glyph that only moves in crisp
 * steps stays sharp while it travels.
 */
const glyphPaints: Array<{ y: number, scale: number, glow: number }> = []

function layoutGlyphs(run: HTMLElement): void {
  glyphLayoutKey = run.textContent + '|' + run.scrollWidth
  tokenBoxes.length = 0
  glyphBoxes.length = 0
  glyphRises.length = 0
  glyphSpeeds.length = 0
  glyphNodes.length = 0
  glyphPaints.length = 0
  for (const node of run.querySelectorAll<HTMLElement>('.qp-lyrics-token'))
    tokenBoxes.push({ left: node.offsetLeft - run.offsetLeft, width: node.offsetWidth })
  for (const node of run.querySelectorAll<HTMLElement>('.qp-lyrics-glyph')) {
    glyphBoxes.push({ left: node.offsetLeft - run.offsetLeft, width: node.offsetWidth })
    glyphRises.push(0)
    glyphSpeeds.push(0)
    glyphNodes.push(node)
    glyphPaints.push({ y: 0, scale: 1, glow: -1 })
    // The trackers start at rest, so the DOM must too — a stale inline
    // transform or halo from before a font change would otherwise survive
    // untouched.
    node.style.transform = ''
    node.style.textShadow = ''
  }
  // Boxes moved, so the wave's position is stale: re-seed it on the next frame
  // rather than gliding from coordinates that belong to the old layout.
  fillSweep = Number.NaN
  gapGlide = 0
  glideToken = -1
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
 * The sweep the gradient is actually painted at, which glides across word gaps.
 *
 * The voice's sweep is exact but discontinuous at a word boundary: `progress`
 * reaches 1 at the end of one token and the next frame it is 0 into the
 * following one, so the boundary teleports across the inter-word gap in a
 * single frame. It is only eight or nine pixels, but at two words a second that
 * is a visible tick on every word — the one place the fill still read as
 * stepped rather than swept.
 *
 * So a token change starts a short glide: the boundary leaves where the last
 * word ended and arrives at the new word within ~90ms, on a smoothstep so it
 * neither starts nor stops abruptly. Inside a token the value *is* the voice's
 * own, exactly — the glide is a repair for the gap, not a filter over the fill.
 */
let fillSweep = Number.NaN
/** Seconds left in the glide across the current gap. */
let gapGlide = 0
/** Where the glide started, i.e. where the previous word ended. */
let gapFrom = 0
/** Token the last glide was started for, so a glide starts once per boundary. */
let glideToken = -1
/**
 * How long the boundary takes to cross a word's margin.
 *
 * At 90ms this was five frames — long enough to avoid a single-frame teleport,
 * short enough that the eye still saw a step. Measured against the pan, which
 * now reads this same value, a five-frame crossing put 0.15px of per-frame
 * acceleration into the row. Two hundred milliseconds crosses the nine-pixel
 * gap as one continuous slide and lets the pan ride it without a bump, while
 * still arriving before the next word is sung.
 */
const GAP_GLIDE = 0.2

function glideSweep(exact: number, head: LyricPlayhead, dt: number): number {
  if (Number.isNaN(fillSweep)) {
    fillSweep = exact
    glideToken = head.token
    return fillSweep
  }
  if (head.token !== glideToken) {
    glideToken = head.token
    // Only a genuine forward jump needs repairing; a backwards seek (a replay,
    // a scrub) should land exactly where the voice is, not slide there.
    if (exact - fillSweep > 1)
      gapGlide = GAP_GLIDE
    gapFrom = fillSweep
  }
  if (gapGlide > 0) {
    gapGlide = Math.max(0, gapGlide - dt)
    const k = 1 - gapGlide / GAP_GLIDE
    fillSweep = gapFrom + (exact - gapFrom) * (k * k * (3 - 2 * k))
  }
  else {
    fillSweep = exact
  }
  return fillSweep
}

/**
 * How far one glyph rides up the arc, 0..1, from where the voice is.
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
  // 1.4 rather than a sharpening power: with the radius opened up to 3.4em, a
  // steeper curve would put the shoulders back on the floor and turn the arc
  // into the single-glyph bump it used to be. This exponent is what makes the
  // neighbours sit at 0.77 / 0.32 instead of 0.9 / 0.5 — a slope the eye reads
  // as continuous, without the flat top that a raw cosine gives.
  const curve = 0.5 + 0.5 * Math.cos((distance / radius) * Math.PI)
  return curve ** 1.4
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
 * A syllable's weight as a crest amplitude, 0.82..1.
 *
 * Squashed rather than passed through: see `peakHeight` in `applyLine` for why
 * a raw weight pumps the whole line once per word. The curve is deliberately
 * flat in the middle so ordinary unstressed syllables all land at about the same
 * height and only a genuinely held note stands above them.
 */
function crestWeight(weight: number): number {
  const normalised = Math.min(1, Math.max(0, (weight - 0.7) / 1.3))
  return 0.82 + 0.18 * normalised
}

/**
 * Half-width of the arc, in em of the lyric type.
 *
 * This is what decides whether the effect reads as an *arc* or as a highlight.
 * At 1.3em the wave could only ever lean on two glyphs — one bright letter with
 * a neighbour slightly higher — and the eye reads that as a marker, not a curve.
 * At 3.4em a typical Latin word puts seven glyphs on one continuous slope
 * (0.04 / 0.32 / 0.77 / 1 / 0.77 / 0.32 / 0.04), which is the shape that reads
 * as a line bending. A Han character still owns the crest alone.
 */
const ARC_RADIUS_EM = 3.4

/**
 * How tall the crest stands, as a fraction of the type size.
 *
 * This is the other half of the "arc" idea: the letters on the crest are not
 * only lifted, they are *bigger*. A pure translate looks like the line was
 * pushed up; a size difference looks like the line is curving toward the
 * listener, which is what the wave is meant to say. Size and lift are driven by
 * the same number, so a heavy syllable grows and rises together and a light one
 * does neither — a crest that rose without growing read as a bulge.
 *
 * The pair is budgeted against the row's clip box: at a full weight of 3 the
 * lift is 3 × 0.062 ≈ 0.19em and the swell grows the glyph ~0.17em above its
 * origin, so `.qp-lyrics-line` pads 0.44em to clear the crest.
 */
const CREST_RISE_EM = 0.062
/** How much the crest glyph grows per unit of rise. Peaks near 17% at weight 3. */
const CREST_SCALE = 0.055

/**
 * One glyph's spring toward its arc target.
 *
 * Two rates, and the pair is what makes the wave feel pulled rather than
 * driven: a glyph rises on a stiffer spring and falls on a sloppier one, so the
 * crest arrives with the voice and then relaxes behind it. A single symmetric
 * spring made the whole hump look like a rigid stamp sliding across the line —
 * every letter moving in lockstep at the same speed.
 *
 * Both rates came down sharply from 4.6 / 3.0 and then again from 3.3 / 2.5.
 * The reason is measured rather than aesthetic: the thing that reads as a
 * shiver is not the wave's *speed*, it is its frame-to-frame acceleration, and
 * that scales with the square of the spring's frequency. Running the same
 * sweep through a 3.3 Hz glyph gave 0.036px of per-frame acceleration; at
 * 2.2 Hz it is 0.021 — a 42% reduction in the shake, with the wave still
 * crossing a word well inside a syllable. A stiffer spring is what makes a
 * line look *busy*: every glyph arrives and stops independently, so the eye
 * sees a hundred small settle points per line instead of one travelling wave.
 *
 * The asymmetry stays because it is what makes the crest trail the voice by a
 * visible amount rather than snapping onto it.
 */
const RISE_HZ = 2.2
const FALL_HZ = 1.8
const GLYPH_ZETA = 0.99

function stepGlyph(rise: number, speed: number, target: number, dt: number): [number, number] {
  const omega = (target > rise ? RISE_HZ : FALL_HZ) * Math.PI * 2
  const stiffness = omega * omega
  const damping = 2 * GLYPH_ZETA * omega
  const steps = Math.min(6, Math.max(1, Math.ceil(dt / (1 / 240))))
  const h = dt / steps
  let x = rise
  let v = speed
  for (let index = 0; index < steps; index += 1) {
    v += ((target - x) * stiffness - v * damping) * h
    x += v * h
  }
  // Arriving is a decision, not an asymptote: a spring that never quite reaches
  // rest keeps writing a hundredth of a pixel forever, which keeps every glyph
  // in a fresh compositor layer for the whole song.
  if (Math.abs(target - x) < 0.002 && Math.abs(v) < 0.04) {
    x = target
    v = 0
  }
  return [x, v]
}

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
/**
 * Advance the sweep for this frame, before anything reads it.
 *
 * Split out of `applyLine` because two things now depend on the result: the
 * glyphs the gradient is painted on, and the pan, which tracks the same
 * continuous position rather than re-deriving one from the raw playhead. Moving
 * the pan onto the unrepaired sweep is what made every word boundary a nine
 * pixel jump for the follow spring to chase.
 *
 * Returns 0 and clears the state when there is no line to paint, so a caller
 * cannot read a sweep left over from the line that just left.
 */
function advanceSweep(): number {
  if (!lineRun || mode.value !== 'line') {
    fillSweep = Number.NaN
    gapGlide = 0
    glideToken = -1
    peakHeight = 0
    return Number.NaN
  }
  // The glide repairs the gap *between* tokens, so it is stepped by the same
  // elapsed time the springs use — a fixed per-frame step would make the repair
  // land twice as fast at 120 Hz, which is exactly the kind of difference that
  // made the fill read as uneven across displays.
  fillSweep = glideSweep(sweepAt(live), live, frameDt)
  return fillSweep
}

function applyLine(): void {
  if (Number.isNaN(fillSweep)) {
    return
  }
  const head = live
  const sweep = fillSweep
  const dt = frameDt
  // The wave rides the repaired sweep directly.
  //
  // It used to have a second lag of its own on top — a separate `arcSweep`
  // chasing `fillSweep` at 18/s — which stacked two exponential filters in
  // series. Measured against a steady sweep, the crest ended up 21px behind the
  // voice: most of a character width, so the lift visibly trailed the letters
  // being lit. `fillSweep` is already the smoothed position (it repairs the
  // word gaps), and every glyph has its own spring on top of that; a third
  // filter in between bought nothing but lag. The two lags that remain are the
  // ones that do work — the sweep's, across silence, and the glyph's, which is
  // the stretch itself.
  const currentToken = head.token >= 0 ? head.frame?.tokens[head.token] : undefined
  // The crest's size rides the syllable's weight, but *compressed*.
  //
  // Using the weight directly as an amplitude makes the whole line pump: a
  // lyric alternates stressed and unstressed words, so the peak height swings
  // over a 0.7–3.0 range as the voice moves — a factor of four, once per word.
  // That is not emphasis, it is the line breathing in and out at the tempo, and
  // it reads as the exact shake this is meant to remove. Mapped onto 0.82–1 it
  // still distinguishes a held vowel from a consonant (the crest is visibly
  // taller on the long note) while the line's overall size stays put.
  const targetHeight = head.phase === 'revealing' && head.token >= 0 && !motionReduced()
    ? crestWeight(currentToken?.weight ?? 1)
    : 0
  // Both directions are slower than they were. The old rise (9/s) was tuned to
  // make the crest snap onto a new syllable, which made every word change read
  // as a beat; a crest is meant to swell toward the note, not to hit it.
  const swell = dt > 0 ? 1 - Math.exp(-dt * (targetHeight > peakHeight ? 4.2 : 2.4)) : 1
  peakHeight += (targetHeight - peakHeight) * swell
  if (Math.abs(targetHeight - peakHeight) < 0.004)
    peakHeight = targetHeight
  const em = fontSize.value || LYRIC_FONT_DEFAULT
  const radius = ARC_RADIUS_EM * em
  for (let index = 0; index < glyphNodes.length; index += 1) {
    const box = glyphBoxes[index]
    const node = glyphNodes[index]
    if (!box || !node)
      continue
    const fill = glyphFill(sweep, box, em)
    setVar(node, '--qp-fill', fill.fill)
    setVar(node, '--qp-feather', fill.feather)
    // The spring is the smoothing, and its asymmetry is the stretch: the crest
    // is caught by the stiff rise and released by the slower fall, so the wave
    // trails behind the voice instead of being dragged along by it.
    const target = arcAt(sweep, box, radius) * peakHeight
    const [rise, speed] = stepGlyph(glyphRises[index] ?? 0, glyphSpeeds[index] ?? 0, target, dt)
    glyphRises[index] = rise
    glyphSpeeds[index] = speed
    // The curve is drawn by *size* as much as by height: crest glyphs are
    // larger, and the enlargement is the arc the eye actually reads. Lift and
    // swell are both quantised before they reach the DOM — see `glyphPaints`.
    //
    // The scale is deliberately *not* clamped to the arc's own 0..1: `rise`
    // carries the syllable's weight, so a held vowel on the crest grows to ~1.17×
    // while a staccato consonant next to it barely reaches 1.03×. That
    // difference in type size between neighbouring glyphs is what makes the line
    // look like it is bending rather than being pushed.
    //
    // Only the height grows.
    //
    // A horizontal component was tested and removed. Growing the glyph's width
    // changes the *visual* gap to its neighbours, so as the wave passes, the
    // space between every pair of letters breathes in and out by half a pixel —
    // measured at 0.52px of pulse on a normal line. That is not a size change
    // the eye reads as a curve, it is the line's letter-spacing wobbling, and it
    // is one of the things that made the type look like it was shivering.
    //
    // It also forced the browser to resample horizontally scaled text, which
    // softens the glyph edge on the exact letters the eye is tracking. Growing
    // only in Y resamples vertically — which is where an ink edge has no
    // neighbouring white space to reveal it — and leaves the tracking alone.
    const y = Math.round(rise * -CREST_RISE_EM * em * 10) / 10
    const scaleY = Math.round((1 + rise * CREST_SCALE) * 1000) / 1000
    const painted = glyphPaints[index]!
    if (y !== painted.y || scaleY !== painted.scale) {
      node.style.transform = y === 0 && scaleY === 1
        ? ''
        : `translateY(${y}px) scaleY(${scaleY})`
      painted.y = y
      painted.scale = scaleY
    }
    // A local bloom on the crest, written straight onto the glyph.
    //
    // It used to be a `drop-shadow()` on the hero, driven by a custom property.
    // That is the single most expensive thing this page ever did: a filter's
    // blur changes the hero's whole filter region, so every glyph of the line
    // was re-rastered sixty times a second to animate one halo. A `text-shadow`
    // on the glyph itself repaints only the glyph that owns it — and it means
    // the light *travels with the curve*, so the crest is the brightest part of
    // the line rather than a uniform wash over it.
    //
    // Saturated at a reference weight of 2, not left proportional: `rise` runs to
    // 3 on a held note, and an alpha that simply multiplied by it would exceed
    // opacity 1 and flatten the halo into a white blob. Past the reference the
    // light stops growing and the *size* keeps carrying the emphasis.
    //
    // Written as a finished string rather than a custom property fed through
    // `calc()`: a `calc()` inside a colour's alpha is where a browser that does
    // not parse it drops the whole declaration, and a shadow is the one style
    // here that a silent drop would leave invisible rather than merely wrong.
    const glow = Math.round(Math.min(1, rise / 2) * 40) / 40
    if (glow !== painted.glow) {
      painted.glow = glow
      node.style.textShadow = glow === 0
        ? ''
        : `0 0 ${(0.22 * em * glow).toFixed(1)}px rgb(255 255 255 / ${(0.3 * glow).toFixed(3)}),`
          + ` 0 0 ${(0.6 * em * glow).toFixed(1)}px rgb(255 255 255 / ${(0.14 * glow).toFixed(3)})`
    }
  }
}

/** How far the sweep has crossed one glyph, and how soft its edge should be. */
function glyphFill(sweep: number, box: Box, em: number): { fill: string, feather: string } {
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
  // narrow `i` and tiny on a wide Han character. It is scaled with the type so
  // the soft edge stays the same *optical* width at 18px and at 64px.
  const feather = Math.min(50, (FEATHER_EM * (em / 34) / box.width) * 100)
  return { fill: `${Math.round(percent * 10) / 10}%`, feather: `${Math.round(feather * 10) / 10}%` }
}

/**
 * Half-width of the soft edge, in em of the lyric type at the default size.
 *
 * Small on purpose: this is the difference between a wipe and a moving band of
 * light. The face is 600-weight at lyric size, so a couple of pixels already
 * reads as a gradient, and anything wider starts to look like the word is
 * being *tinted* rather than being sung.
 *
 * Expressed in em rather than pixels so the edge keeps the same optical width
 * as the type grows: a 4.5px feather is a fifth of a glyph at 18px and a
 * fifteenth at 64px, which made the same line look sharply wiped when small and
 * hazy when large.
 */
const FEATHER_EM = 0.13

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
 * The breath's two values as last written, so a translate is only rewritten
 * when the number actually moved. `-1` forces the first write.
 *
 * `glowNow` is tracked but no longer paints anything: the line's bloom moved
 * from a hero-wide `drop-shadow()` onto each glyph as a `text-shadow` (see
 * `applyLine`), so the light travels with the arc instead of washing the whole
 * line — and stops restaging the hero's filter region every frame.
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
  if (liftNow < 0) {
    liftNow = want.lift
    glowNow = want.glow
  }
  // Damped, but on a short time constant — it only smooths the seam where a
  // line arrives or leaves, it does not shape the wave, because the wave is
  // already a slow cosine that the eye reads as breathing. Damping the wave
  // itself is what turns a rise and fall into a lag.
  //
  // Integrated against elapsed time, so the card breathes at the same rate on
  // any display: the old fixed step ran twice as fast at 120 Hz.
  const settle = frameDt > 0 ? 1 - Math.exp(-frameDt * 7.8) : 1
  liftNow += (want.lift - liftNow) * settle
  glowNow += (want.glow - glowNow) * settle
  if (Math.abs(want.lift - liftNow) < 0.003)
    liftNow = want.lift
  if (Math.abs(want.glow - glowNow) < 0.003)
    glowNow = want.glow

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
}

/**
 * The bloom's alpha, smoothed like the lift and currently unused by the page.
 *
 * Kept as a value rather than deleted so the breath still computes it and a
 * future look can use it without re-deriving, but it costs one multiplication
 * and no style write.
 */
function setVar(el: HTMLElement, name: string, value: string): void {
  if (el.style.getPropertyValue(name) !== value)
    el.style.setProperty(name, value)
}

/**
 * The playhead, smoothed across the capsule's coarse clock samples.
 *
 * This is the single largest source of the shake. The audio element reports
 * `currentTime` on `timeupdate`, which fires about four times a second — so the
 * sample the overlay receives is a position that was true up to a quarter
 * second ago, and it moves in 250ms steps. Interpolating straight from each new
 * sample (`position + (now - at)`) means the whole line is yanked to a new
 * basis four times a second: the sweep jumps backwards and forwards by tens of
 * milliseconds, every glyph's arc target jumps with it, and the eye reads that
 * as vibration even though every individual frame is smooth.
 *
 * So the overlay keeps its own clock and treats each sample as *evidence*:
 * time advances at 1× locally, and a sample is absorbed by nudging the rate
 * rather than by moving the position. A large disagreement is a real jump (a
 * seek, a track change, a resume from pause) and is snapped, because slewing a
 * half-second of error would look like the lyric dragging behind the voice.
 */
let clockAt = 0
/** Local playback rate, 1 with a small correction while catching up to a sample. */
let clockRate = 1
let clockSeeded = false
/** How hard a sample's error is absorbed, in seconds of rate per second of error. */
const CLOCK_SLEW = 2.2
/** Largest rate correction, so the sweep never visibly speeds up or slows down. */
const CLOCK_SLEW_CAP = 0.06
/** An error past this is a jump, not sampling noise — snap instead of slewing. */
const CLOCK_SNAP = 0.35

function advanceClock(sample: LyricClock): number {
  if (!sample.playing) {
    clockSeeded = false
    clockAt = sample.position
    clockRate = 1
    return clockAt
  }
  // `at` is Date.now(), so the target has to be measured on the same clock. The
  // animation-frame timestamp is a different origin and would seek the line to
  // the end of the song on the first paint.
  const target = sample.position + Math.max(0, Date.now() - sample.at) / 1000
  if (!clockSeeded) {
    clockSeeded = true
    clockAt = target
    clockRate = 1
    return clampSeconds(clockAt, sample.duration)
  }

  clockAt += frameDt * clockRate
  const error = target - clockAt
  if (Math.abs(error) > CLOCK_SNAP) {
    // A seek, a loop, a track change: land on it. Slewing this would draw the
    // line in the wrong place for half a second, which is worse than a jump
    // nobody sees because the timestamp moved with it.
    clockAt = target
    clockRate = 1
  }
  else {
    // Absorb the residual by running a hair fast or slow. A proportional term
    // only — an integral one would wind up during a pause and overshoot after
    // the next resume.
    clockRate = 1 + Math.max(-CLOCK_SLEW_CAP, Math.min(CLOCK_SLEW_CAP, error * CLOCK_SLEW))
  }
  return clampSeconds(clockAt, sample.duration)
}function clampSeconds(seconds: number, duration: number): number {
  return duration > 0 ? Math.min(seconds, duration) : seconds
}

function structural(head: LyricPlayhead): string {
  return `${head.frame?.index ?? -1}|${head.phase}|${head.token}`
}

function paint(): void {
  const sample = clock.value
  if (!sample || status.value !== 'ready')
    return
  now = advanceClock(sample)
  const next = timeline.value.stateAt(now)
  live = next
  const sign = structural(next)
  if (sign === painted)
    return
  painted = sign
  playhead.value = next
}

/**
 * One painted frame.
 *
 * Everything below `paint` is arithmetic against a cached layout: no
 * `scrollWidth`, no `offsetLeft`, no forced reflow. The three eased values —
 * the row follow, the glyph arc, and the card's breath — are all integrated
 * against `frameDt`, and the writes they produce are quantised and skipped when
 * nothing visible moved.
 */
function tick(stamp: number): void {
  // A first frame has nothing to compare against, and a resumed tab can report a
  // multi-second gap; both are clamped to one plausible frame instead of being
  // fed to a spring as a huge step.
  frameDt = frameAt === 0 ? 1 / 60 : Math.min(1 / 20, Math.max(0, (stamp - frameAt) / 1000))
  if (frameDt === 0)
    frameDt = 1 / 60
  frameAt = stamp
  paint()
  advanceSweep()
  follow()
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
  // it, and cheaper than watching the row for the rest of the track's life. The
  // window is resized with the type, so the row's viewport width changes too —
  // `measure` caches both, and the follow picks the new pair up next frame.
  void nextTick(() => {
    measure()
    follow()
    lineSpring.x = shiftTarget
    transSpring.x = translationTarget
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

const bridge = import.meta.client ? window.quickplay?.lyrics : undefined

watch(frameIndex, () => {
  // Drop the previous line's pan before this line paints, or the new words
  // inherit a shift that belonged to the line that just left. The pre-flush
  // watch runs before the leaving node is patched, so that node keeps the
  // shift it already had while it fades out.
  userUntil = 0
  dragging.value = false
  lineShift = 0
  translationShift = 0
  shiftTarget = 0
  translationTarget = 0
  lineSpring.x = 0
  lineSpring.v = 0
  transSpring.x = 0
  transSpring.v = 0
  // A new line starts its sweep at the point being sung. Carrying the previous
  // line's position over would glide the wave in from wherever the old line
  // ended, which is a different length and a different set of glyphs.
  fillSweep = Number.NaN
  // Same for the crest's height and the glyph trackers themselves. Left alone,
  // the new line's first frames would inherit the *previous* line's rise and
  // swell and then settle from it — a visible dip on arrival, right where the
  // listener is looking. Zeroing them means the first frame of a line is flat
  // and the wave grows out of the line rather than sliding down into it.
  peakHeight = 0
  for (let index = 0; index < glyphRises.length; index += 1) {
    glyphRises[index] = 0
    glyphSpeeds[index] = 0
  }
  void nextTick(() => {
    // The new words are on screen, so this is the one moment their offsets are
    // worth measuring: `measure` also lays out the glyph boxes and caches the
    // row widths the follow reads on every frame after.
    measure()
    // Seed the sweep *before* the first `follow`, or the follow would be asked
    // to place a row at a position that does not exist yet. Left unseeded it
    // would either skip (leaving the row on the previous line's offset) or, if
    // the NaN reached the spring, freeze the pan for the whole line — which is
    // what cut the final word off the end of a long line.
    //
    // `paint` first: this callback is not inside `tick`, so the playhead may
    // still describe the line that just left. Seeding from it would place the
    // new row at the old line's syllable.
    paint()
    advanceSweep()
    follow()
    lineSpring.x = shiftTarget
    lineSpring.v = 0
    transSpring.x = translationTarget
    transSpring.v = 0
    lineShift = shiftTarget
    translationShift = translationTarget
    resetRunWrite()
    writeRun(lineRun, shiftTarget, 'line')
    writeRun(transRun, translationTarget, 'trans')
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

/**
 * Re-measure whenever the card's own size changes.
 *
 * The follow reads cached widths, so anything that resizes the card without
 * changing the line — the main process growing the window with the type size,
 * a display change, a user drag — would leave the cache stale and the follow
 * pointing at the wrong place. A resize observer is the only reliable signal
 * for all three, and it fires rarely enough to re-measure inline.
 */
let resizeWatch: ResizeObserver | undefined

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  const el = card.value
  if (el)
    gsap.set(el, motionReduced() ? { autoAlpha: 1 } : { autoAlpha: 0, y: 8, scale: 0.96 })
  // A late font load changes every glyph's advance without changing the line, so
  // the first measurement after a line arrives can be a frame early. Waiting for
  // the faces to be ready and re-measuring once is cheap and removes the one
  // case where the arc and the fill sit a fraction of a word off.
  void document.fonts?.ready.then(() => {
    measure()
    follow()
  })
  if (el && typeof ResizeObserver !== 'undefined') {
    resizeWatch = new ResizeObserver(() => {
      measure()
      follow()
    })
    resizeWatch.observe(el)
    const viewport = viewportEl.value
    if (viewport)
      resizeWatch.observe(viewport)
  }
  frame = requestAnimationFrame(tick)
  bridge?.ready()
})

onScopeDispose(() => {
  offState?.()
  offClock?.()
  offShown?.()
  offHidden?.()
  offHover?.()
  resizeWatch?.disconnect()
  resizeWatch = undefined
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
                  <span class="qp-lyrics-run">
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
                  <span class="qp-lyrics-run">{{ translation }}</span>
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
