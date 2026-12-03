/**
 * The lyric line's frame-by-frame renderer.
 *
 * Everything here runs up to a hundred times a second, so it is written under one
 * rule: **no layout reads, no reactive writes.** The row's widths and every glyph's
 * box are measured when the line changes and cached; the frame loop then only does
 * arithmetic and writes styles directly onto the few elements that changed.
 *
 * Routing this through Vue was the original problem: a `:style` binding on the sweep
 * means a whole-subtree patch per frame to move one gradient, and the playhead is
 * only published a hundred times per token, so the fill stepped. So the DOM is
 * written by hand — through `setVar`, which skips a write when the value is
 * unchanged, and through quantised transforms, which skip a write when the glyph sits
 * between grid points.
 *
 * Three sub-motions compose the picture:
 *
 * - `sweep` — one pixel position along the row, gliding across word gaps.
 * - `arc` — each glyph's lift and swell as the sweep passes it, on its own spring.
 * - `follow` — the row's horizontal pan, chasing the same sweep on a second spring.
 *
 * The caller drives the order: advance the sweep, then follow, then paint. The follow
 * reads the *repaired* sweep, so it tracks one continuous position instead of
 * teleporting on every word.
 */

import type { LyricPlayhead } from '@quickplay/lyrics'
import { motionReduced } from '~/utils/motion'
import {
  ARC_RADIUS_EM,
  CREST_RISE_EM,
  CREST_SCALE,
  GAP_GLIDE,
  NO_BREATH,
  PAN_HOLD_MS,
  arcAt,
  breath,
  clampShift,
  contentShift,
  crestWeight,
  glyphExitOpacity,
  glyphFill,
  stepGlyph,
  stepSpring,
  sweepAt,
  type Box,
  type Breath,
  type Spring,
} from '~/utils/lyrics-motion'

export function useLyricMotion(input: {
  /** One of `message`, `line`, or `dots`. */
  mode: () => string
  /** The type size, in CSS pixels. */
  fontSize: () => number
  /** Seconds the last frame took. */
  frameDelta: () => number
  /** The continuous time the last frame painted at, for the breath's phase. */
  seconds: () => number
  /** The playhead the last frame used, which may be ahead of the reactive one. */
  head: () => LyricPlayhead
  /**
   * Re-derives the playhead from the clock.
   *
   * Taken as a callback rather than called from the frame loop here, because a line
   * change has to paint *before* it measures — the playhead still describes the line
   * that just left otherwise, and the row would be placed at the old line's syllable.
   */
  paint: () => void
  /** The two rows the frame loop writes to; null while a line is swapping. */
  lineRow: () => HTMLElement | null
  translationRow: () => HTMLElement | null
  hero: () => HTMLElement | null
}) {
  /* ---- rows -------------------------------------------------------------- */

  /** True when either row is wider than the card, which is when a drag pans text. */
  const overflow = ref(false)
  /** True while a drag is in progress; auto-follow stands down. */
  const dragging = ref(false)

  /** The two rows' horizontal offsets, in pixels. Positive centres a short row.
   *
   * Plain numbers, not refs. They are rewritten on every animation frame, and a ref
   * write for a number nobody else renders reconciles the line's whole subtree sixty
   * times a second to move one transform.
   */
  let lineShift = 0
  let translationShift = 0

  /**
   * The two rows, and the four widths the follow is computed from.
   *
   * All of it is layout, and layout only changes when the words, the type size, or the
   * card does — so it is measured at exactly those moments and read from the cache in
   * between. `scrollWidth`/`clientWidth` on every frame is a forced synchronous layout
   * every frame, which is what made a long line drag the whole card down to the frame
   * budget.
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

  /** Where the auto-follow wants the two rows. A drag writes these directly. */
  let shiftTarget = 0
  let translationTarget = 0
  /** Auto-follow stays out until this timestamp, so a manual pan can be read. */
  let userUntil = 0
  let dragOriginX = 0
  let dragOriginLine = 0
  let dragOriginTrans = 0

  const lineSpring: Spring = { x: 0, v: 0 }
  const transSpring: Spring = { x: 0, v: 0 }

  function runOf(el: HTMLElement | null): HTMLElement | null {
    const run = el?.querySelector('.qp-lyrics-run')
    return run instanceof HTMLElement ? run : null
  }

  /**
   * Move one row and fade any lyric glyphs crossing its left edge.
   *
   * Written straight to the element rather than through a `:style` binding: the offset
   * is recomputed sixty times a second and never read by anything but the compositor.
   * The inline style is cleared only when the row settles at exactly zero.
   */
  function writeRun(run: HTMLElement | null, value: number, which: 'line' | 'trans'): void {
    if (!run)
      return
    const shift = Math.round(value * 10) / 10
    const last = which === 'line' ? lineWritten : transWritten
    if (shift === last)
      return
    if (which === 'line') {
      lineWritten = shift
      for (let index = 0; index < glyphNodes.length; index += 1) {
        const node = glyphNodes[index]!
        const paint = glyphPaints[index]!
        const opacity = Math.round(glyphExitOpacity(glyphBoxes[index]!, shift) * 100) / 100
        if (opacity !== paint.opacity) {
          paint.opacity = opacity
          node.style.opacity = opacity === 1 ? '' : String(opacity)
        }
      }
    }
    else {
      transWritten = shift
    }
    run.style.transform = shift === 0 ? '' : `translate3d(${shift}px,0,0)`
  }

  /** Forget what the rows were last written to, so the next write lands. */
  function resetRunWrite(): void {
    lineWritten = Number.NaN
    transWritten = Number.NaN
  }

  /* ---- glyph cache -------------------------------------------------------- */

  const tokenBoxes: Box[] = []
  const glyphBoxes: Box[] = []
  /** The glyph elements themselves, cached with the boxes: a `querySelectorAll` over
   *  the row every frame is work the line only needs done once. */
  const glyphNodes: HTMLElement[] = []
  /** Each glyph's rise as last written, smoothed per glyph. */
  const glyphRises: number[] = []
  /** Each glyph's velocity, in units per second, so its spring can carry momentum. */
  const glyphSpeeds: number[] = []
  /** Each glyph's painted styles as last written. */
  const glyphPaints: Array<{ y: number, scale: number, glow: number, opacity: number }> = []

  /**
   * What the last glyph layout was built from: the row's text and its width.
   *
   * The text catches a new line; the width catches a type-size step, because the same
   * words set larger are a different layout with different offsets. Anything else that
   * changed is not a reason to throw the cache away — and throwing it away is what made
   * the resize observer and the glyph writer fight.
   */
  let glyphLayoutKey = ''

  function layoutGlyphs(run: HTMLElement): void {
    glyphLayoutKey = run.textContent + '|' + run.scrollWidth
    lineWritten = Number.NaN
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
      glyphPaints.push({ y: 0, scale: 1, glow: -1, opacity: 1 })
      // The trackers start at rest, so the DOM must too — a stale inline transform or
      // halo from before a font change would otherwise survive untouched.
      node.style.transform = ''
      node.style.textShadow = ''
      node.style.opacity = ''
    }
    // Boxes moved, so the wave's position is stale: re-seed it on the next frame rather
    // than gliding from coordinates that belong to the old layout.
    fillSweep = Number.NaN
    gapGlide = 0
    glideToken = -1
  }

  /**
   * Measure the rows: their widths, the card's, and the glyph offsets.
   *
   * Called only when the *layout* can have changed — a new line, a type-size step, a
   * resize — never from the frame loop. `scrollWidth`, `clientWidth` and `offsetLeft`
   * are all forced synchronous layout: reading them every frame makes the browser re-lay
   * the row before it can paint.
   */
  function measure(): void {
    const line = input.lineRow()
    const trans = input.translationRow()
    const nextLineRun = runOf(line)
    const nextTransRun = runOf(trans)
    const lineChanged = nextLineRun !== lineRun
    if (nextTransRun !== transRun)
      transWritten = Number.NaN
    lineRun = nextLineRun
    transRun = nextTransRun
    lineRunWidth = lineRun?.scrollWidth ?? 0
    lineViewWidth = line?.clientWidth ?? 0
    transRunWidth = transRun?.scrollWidth ?? 0
    transViewWidth = trans?.clientWidth ?? 0
    const lineWide = !!line && !!lineRun && lineRunWidth > lineViewWidth + 1
    const transWide = !!trans && !!transRun && transRunWidth > transViewWidth + 1
    overflow.value = input.mode() === 'line' && (lineWide || transWide)
    // Only re-lay the glyph cache when the *words* or the *type size* changed.
    //
    // `layoutGlyphs` rewrites every glyph's inline transform and clears its halo, and it
    // is called from `measure` — which a ResizeObserver invokes. Clearing those
    // transforms changes what the element paints, the observer reports the card as
    // resized, `measure` runs again, and the two chase each other for as long as the line
    // is on screen. That loop is invisible in the numbers (each cycle writes the same
    // values back) but it is a reflow and a full style recalculation per cycle, and what
    // the eye sees of it is the line's glyphs twitching. The cache only has to be rebuilt
    // when its *inputs* changed.
    if (lineRun && (lineChanged || glyphLayoutKey !== lineRun.textContent + '|' + lineRunWidth))
      layoutGlyphs(lineRun)
  }

  /**
   * The sung point, measured along the row rather than the card.
   *
   * Read from the layout cache rather than from the DOM: the boxes were measured when the
   * line was laid out, and transforms never change them. It is the *fill* sweep, not the
   * voice's raw one — the raw sweep teleports across a word's margin at every boundary,
   * and a follow chasing that spends a fifth of a second falling into each jump.
   *
   * `NaN` is a real state here: a new line clears the sweep so it re-seeds at the point
   * being sung instead of gliding in from the last line's end. Feeding it into the pan
   * poisons the spring with `NaN`, which never recovers.
   */
  function sungAnchor(): number {
    return Number.isNaN(fillSweep) ? 0 : fillSweep
  }

  /**
   * Where the rows should be right now, from the cache and the playhead alone.
   *
   * A short row is centred. A long one slides so the syllable being sung stays just left
   * of centre and the rest of the line waits ahead of it. A drag or a horizontal wheel
   * holds that follow off briefly.
   *
   * Split from {@link measure} so the frame loop only does arithmetic: no
   * `scrollWidth`, no `offsetLeft`, no reflow.
   */
  function follow(): void {
    if (dragging.value || Date.now() < userUntil)
      return
    if (!lineRun || input.mode() !== 'line') {
      shiftTarget = 0
      translationTarget = 0
      return
    }
    // A line whose sweep has not been seeded yet — the frame after the line changed —
    // has no position to follow. Leaving the targets at their previous value is correct:
    // they were already placed from the measured layout by the line-change watcher, and
    // the first real sweep arrives on the next frame. A `NaN` here would freeze the pan
    // for the rest of the line.
    if (Number.isNaN(fillSweep))
      return
    const live = input.head()
    shiftTarget = contentShift(lineRunWidth, lineViewWidth, sungAnchor())
    // A finished line reveals its own end.
    //
    // The sweep only ever reaches the *end of the last token*, which is the right place
    // for the fill — nothing past the final word is sung. But the pan has to show that
    // word, and a word can straddle the card's right edge: with the pan anchored a third
    // of the way in, the last few characters of a long line sit outside the clip until the
    // row travels the final stretch. So once the line stops revealing, the anchor is
    // carried to the row's end, which lets the follow reach its own floor.
    if (live.phase !== 'revealing' && live.frame)
      shiftTarget = contentShift(lineRunWidth, lineViewWidth, lineRunWidth)
    if (!transRun) {
      translationTarget = 0
      return
    }
    // The gloss rides the same swept position, mapped onto its own width.
    //
    // It used to count tokens (`index + progress` over the token total), which is a step
    // function: every word boundary moved it by a whole token's share in a single frame,
    // and the last word jumped it to the end. The sweep is already a continuous fraction
    // of the row, so the gloss follows the voice at the same rate the lyric does —
    // including the extra beat a longer line needs to catch up when the two do not have
    // the same number of words.
    //
    // Once the line stops revealing the gloss goes to its own end, for the same reason the
    // lyric row does: a finished line is meant to be read, and the tail of a translation
    // is exactly what a fixed anchor would leave clipped.
    const sung = live.phase !== 'revealing'
    const along = sung ? 1 : lineRunWidth > 0 ? Math.min(1, Math.max(0, fillSweep / lineRunWidth)) : 0
    translationTarget = contentShift(transRunWidth, transViewWidth, transRunWidth * along)
  }

  function easeShift(): void {
    const dt = input.frameDelta()
    if (dragging.value || motionReduced()) {
      lineSpring.x = shiftTarget
      lineSpring.v = 0
      transSpring.x = translationTarget
      transSpring.v = 0
    }
    else {
      stepSpring(lineSpring, shiftTarget, dt)
      stepSpring(transSpring, translationTarget, dt)
    }
    lineShift = lineSpring.x
    translationShift = transSpring.x
    writeRun(lineRun, lineShift, 'line')
    writeRun(transRun, translationShift, 'trans')
  }

  /* ---- dragging ---------------------------------------------------------- */

  function shiftBy(baseLine: number, baseTrans: number, delta: number): void {
    if (lineRun && lineViewWidth > 0)
      shiftTarget = clampShift(baseLine, delta, lineViewWidth, lineRunWidth)
    if (transRun && transViewWidth > 0)
      translationTarget = clampShift(baseTrans, delta, transViewWidth, transRunWidth)
    userUntil = Date.now() + PAN_HOLD_MS
    if (dragging.value || motionReduced())
      easeShift()
  }

  function onPanDown(event: PointerEvent, viewport: HTMLElement | null): void {
    if (!overflow.value || event.button !== 0)
      return
    dragging.value = true
    dragOriginX = event.clientX
    dragOriginLine = lineShift
    dragOriginTrans = translationShift
    shiftTarget = lineShift
    translationTarget = translationShift
    viewport?.setPointerCapture(event.pointerId)
  }

  function onPanMove(event: PointerEvent): void {
    if (!dragging.value)
      return
    shiftBy(dragOriginLine, dragOriginTrans, event.clientX - dragOriginX)
  }

  function onPanUp(event: PointerEvent, viewport: HTMLElement | null): void {
    if (viewport?.hasPointerCapture(event.pointerId))
      viewport.releasePointerCapture(event.pointerId)
    if (!dragging.value)
      return
    dragging.value = false
    userUntil = Date.now() + PAN_HOLD_MS
  }

  /** Pans by an already-normalised wheel delta, in pixels. */
  function panBy(delta: number): void {
    if (!overflow.value || dragging.value || delta === 0)
      return
    const held = Date.now() < userUntil
    shiftBy(held ? shiftTarget : lineShift, held ? translationTarget : translationShift, -delta)
  }

  /* ---- sweep ------------------------------------------------------------- */

  /**
   * The sweep the gradient is actually painted at, which glides across word gaps.
   *
   * The voice's sweep is exact but discontinuous at a word boundary: `progress` reaches 1
   * at the end of one token and the next frame it is 0 into the following one, so the
   * boundary teleports across the inter-word gap in a single frame. It is only eight or
   * nine pixels, but at two words a second that is a visible tick on every word — the one
   * place the fill still read as stepped rather than swept.
   *
   * So a token change starts a short glide: the boundary leaves where the last word ended
   * and arrives at the new word within ~200ms, on a smoothstep so it neither starts nor
   * stops abruptly. Inside a token the value *is* the voice's own, exactly — the glide is
   * a repair for the gap, not a filter over the fill.
   */
  let fillSweep = Number.NaN
  /** Seconds left in the glide across the current gap. */
  let gapGlide = 0
  /** Where the glide started, i.e. where the previous word ended. */
  let gapFrom = 0
  /** Token the last glide was started for, so a glide starts once per boundary. */
  let glideToken = -1

  function glideSweep(exact: number, head: LyricPlayhead, dt: number): number {
    if (Number.isNaN(fillSweep)) {
      fillSweep = exact
      glideToken = head.token
      return fillSweep
    }
    if (head.token !== glideToken) {
      const previous = tokenBoxes[glideToken]
      const next = tokenBoxes[head.token]
      if (head.token !== glideToken + 1) {
        gapGlide = 0
      }
      else if (previous && next && next.left - (previous.left + previous.width) > 1) {
        gapGlide = GAP_GLIDE
        gapFrom = fillSweep
      }
      glideToken = head.token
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
   * Advance the sweep for this frame, before anything reads it.
   *
   * Split out because two things depend on the result: the glyphs the gradient is painted
   * on, and the pan, which tracks the same continuous position rather than re-deriving one
   * from the raw playhead.
   */
  function advanceSweep(): number {
    if (!lineRun || input.mode() !== 'line') {
      fillSweep = Number.NaN
      gapGlide = 0
      glideToken = -1
      peakHeight = 0
      return Number.NaN
    }
    // The glide repairs the gap *between* tokens, so it is stepped by the same elapsed
    // time the springs use — a fixed per-frame step would make the repair land twice as
    // fast at 120 Hz, which is exactly the kind of difference that made the fill read as
    // uneven across displays.
    fillSweep = glideSweep(sweepAt(input.head(), tokenBoxes), input.head(), input.frameDelta())
    return fillSweep
  }

  /* ---- arc --------------------------------------------------------------- */

  /**
   * The peak of the arc, in syllable-weights.
   *
   * Not a constant and not binary: it follows the weight of the word being sung, so a
   * held vowel lifts higher and a staccato consonant barely leans. The two rates are
   * deliberately slow and asymmetric — a fast up-rate makes the height pump once per word
   * as the target jumps between weights, which is the shiver this is avoiding; a slow
   * down-rate lets the phrase settle instead of cutting.
   */
  let peakHeight = 0

  function applyLine(): void {
    if (Number.isNaN(fillSweep))
      return
    const head = input.head()
    const sweep = fillSweep
    const dt = input.frameDelta()
    const currentToken = head.token >= 0 ? head.frame?.tokens[head.token] : undefined
    const targetHeight = head.phase === 'revealing' && head.token >= 0 && !motionReduced()
      ? crestWeight(currentToken?.weight ?? 1)
      : 0
    // Both directions are slower than they were. The old rise (9/s) was tuned to make the
    // crest snap onto a new syllable, which made every word change read as a beat; a crest
    // is meant to swell toward the note, not to hit it.
    const swell = dt > 0 ? 1 - Math.exp(-dt * (targetHeight > peakHeight ? 4.2 : 2.4)) : 1
    peakHeight += (targetHeight - peakHeight) * swell
    if (Math.abs(targetHeight - peakHeight) < 0.004)
      peakHeight = targetHeight
    const em = input.fontSize() || 34
    const radius = ARC_RADIUS_EM * em
    for (let index = 0; index < glyphNodes.length; index += 1) {
      const box = glyphBoxes[index]
      const node = glyphNodes[index]
      if (!box || !node)
        continue
      const fill = glyphFill(sweep, box, em)
      setVar(node, '--qp-fill', fill.fill)
      setVar(node, '--qp-feather', fill.feather)
      // The spring is the smoothing, and its asymmetry is the stretch: the crest is caught
      // by the stiff rise and released by the slower fall, so the wave trails behind the
      // voice instead of being dragged along by it.
      const target = arcAt(sweep, box, radius) * peakHeight
      const [rise, speed] = stepGlyph(glyphRises[index] ?? 0, glyphSpeeds[index] ?? 0, target, dt)
      glyphRises[index] = rise
      glyphSpeeds[index] = speed
      // The curve is drawn by *size* as much as by height: crest glyphs are larger, and
      // the enlargement is the arc the eye actually reads. Lift and swell are quantised
      // before they reach the DOM.
      //
      // The scale is deliberately *not* clamped to the arc's own 0..1: `rise` carries the
      // syllable's weight, so a held vowel on the crest grows to ~1.17× while a staccato
      // consonant next to it barely reaches 1.03×. That difference in type size between
      // neighbouring glyphs is what makes the line look like it is bending rather than
      // being pushed.
      //
      // Only the height grows. A horizontal component was tested and removed: growing the
      // glyph's width changes the *visual* gap to its neighbours, so as the wave passes the
      // space between every pair of letters breathes in and out by half a pixel, which
      // reads as the line's letter-spacing wobbling rather than as a curve. It also forced
      // the browser to resample horizontally scaled text, softening the glyph edge on the
      // exact letters the eye is tracking.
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
      // It used to be a `drop-shadow()` on the hero, driven by a custom property. That is
      // the single most expensive thing this view ever did: a filter's blur changes the
      // hero's whole filter region, so every glyph of the line was re-rastered sixty times
      // a second to animate one halo. A `text-shadow` on the glyph itself repaints only the
      // glyph that owns it — and it means the light *travels with the curve*, so the crest
      // is the brightest part of the line rather than a uniform wash over it.
      //
      // Saturated at a reference weight of 2, not left proportional: `rise` runs to 3 on a
      // held note, and an alpha that simply multiplied by it would exceed opacity 1 and
      // flatten the halo into a white blob. Past the reference the light stops growing and
      // the *size* keeps carrying the emphasis.
      //
      // Written as a finished string rather than a custom property fed through `calc()`: a
      // `calc()` inside a colour's alpha is where a browser that does not parse it drops
      // the whole declaration, and a shadow is the one style here that a silent drop would
      // leave invisible rather than merely wrong.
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

  /* ---- breath ------------------------------------------------------------ */

  /** The breath's two values as last written, so a translate is only rewritten when the
   *  number actually moved. `-1` forces the first write. */
  let glowNow = -1
  let liftNow = -1

  function applyBeat(): void {
    const hero = input.hero()
    if (!hero)
      return
    const active = input.mode() === 'line' && !motionReduced()
    const want: Breath = active ? breath(input.head(), input.seconds()) : NO_BREATH
    // First frame: start where the voice is instead of riding up from a stand-in.
    if (liftNow < 0) {
      liftNow = want.lift
      glowNow = want.glow
    }
    // Damped, but on a short time constant — it only smooths the seam where a line
    // arrives or leaves, it does not shape the wave, because the wave is already a slow
    // cosine the eye reads as breathing. Damping the wave itself is what turns a rise and
    // fall into a lag.
    //
    // Integrated against elapsed time, so the card breathes at the same rate on any
    // display: the old fixed step ran twice as fast at 120 Hz.
    const dt = input.frameDelta()
    const settle = dt > 0 ? 1 - Math.exp(-dt * 7.8) : 1
    liftNow += (want.lift - liftNow) * settle
    glowNow += (want.glow - glowNow) * settle
    if (Math.abs(want.lift - liftNow) < 0.003)
      liftNow = want.lift
    if (Math.abs(want.glow - glowNow) < 0.003)
      glowNow = want.glow

    // Travel, not scale: the line floats on its baseline by a hair. Scaling type resamples
    // the glyphs and softens them on every breath, and this runs for as long as the line is
    // on screen — the one thing that must not happen is the letterforms being redrawn
    // slightly differently twice a second. The independent `translate` property is used
    // rather than `transform` so it cannot collide with the line-change animation the
    // transition owns.
    //
    // The travel is sub-pixel at the small end of the type range on purpose: a lyric card
    // that visibly bobs is distracting, while one that has to be caught out of the corner of
    // the eye reads as alive.
    const float = liftNow > 0.004 ? `0 ${(-0.055 * liftNow).toFixed(4)}em` : ''
    if (hero.style.translate !== float)
      hero.style.translate = float
  }

  /* ---- per-line reset ---------------------------------------------------- */

  /**
   * Clears the per-line state before a new line paints.
   *
   * Left alone, the new line's first frames would inherit the *previous* line's rise,
   * swell, and pan and settle from them — a visible dip on arrival, right where the
   * listener is looking. Zeroing them means the first frame of a line is flat and the wave
   * grows out of the line rather than sliding down into it.
   */
  function resetForLine(): void {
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
    // A new line starts its sweep at the point being sung. Carrying the previous line's
    // position over would glide the wave in from wherever the old line ended, which is a
    // different length and a different set of glyphs.
    fillSweep = Number.NaN
    peakHeight = 0
    for (let index = 0; index < glyphRises.length; index += 1) {
      glyphRises[index] = 0
      glyphSpeeds[index] = 0
    }
  }

  /**
   * Places a freshly rendered line: measure, then put the rows flat on the voice.
   *
   * Called from the line-change watcher, not from the frame loop, and the order is the
   * whole reason it exists separately. The playhead must be painted first, because this
   * runs outside `tick` and it may still describe the line that just left. The sweep has
   * to be seeded *before* the first `follow`, or the follow is asked to place a row at a
   * position that does not exist yet — and a `NaN` reaching the spring would freeze the
   * pan for the whole line, which is what once cut the final word off a long line.
   *
   * The rows are placed rather than eased: a new line should *arrive* at its position,
   * not slide into it from the previous line's offset.
   */
  function seat(): void {
    input.paint()
    measure()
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
  }

  /** Re-measures and re-places, for a type-size step that changes every offset. */
  function reseat(): void {
    measure()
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
  }

  /* ---- one frame --------------------------------------------------------- */

  /**
   * Advance every motion by one frame.
   *
   * The caller paints the playhead first — `paint` is the first thing here so that a
   * line change reusing this path still starts from the right position.
   *
   * Order inside is load-bearing: the sweep advances before the follow reads it, and
   * the follow eases before the arc paints from the same value.
   */
  function tick(): void {
    input.paint()
    advanceSweep()
    follow()
    easeShift()
    applyLine()
    applyBeat()
  }

  return {
    overflow,
    dragging,
    measure,
    follow,
    resetForLine,
    seat,
    reseat,
    tick,
    onPanDown,
    onPanMove,
    onPanUp,
    panBy,
  }
}

/**
 * Write a custom property only when it changed.
 *
 * A hundred identical writes a second are invisible but not free: each one invalidates
 * the element's computed style, and the browser has already done that work for this
 * value. The comparison is against the inline value, which is exactly what was written
 * last.
 */
function setVar(el: HTMLElement, name: string, value: string): void {
  if (el.style.getPropertyValue(name) !== value)
    el.style.setProperty(name, value)
}

export type LyricMotion = ReturnType<typeof useLyricMotion>
