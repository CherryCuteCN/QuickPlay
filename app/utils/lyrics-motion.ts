/**
 * The lyric view's motion maths.
 *
 * Pure functions and named constants only — no DOM, no refs, no timers. Everything
 * here is called from the frame loop, sometimes a hundred times a second, so it is
 * kept free of allocation and of anything that could force a layout.
 *
 * The three ideas this file encodes, each of which took a few iterations to get
 * right, are documented where they are implemented: a spring is integrated in
 * seconds rather than frames, the sweep glides across word gaps, and the crest is
 * drawn by size as much as by lift.
 */

import type { LyricPlayhead, LyricToken } from '@quickplay/lyrics'

/** A laid-out box, cached so the frame loop never reads `offsetLeft`. */
export interface Box {
  left: number
  width: number
}

/**
 * The row elements the lyric frame loop writes to.
 *
 * A stable object mutated by `LyricsLine` rather than a template ref, because while a
 * line swaps both the leaving and the entering block are briefly in the DOM and a single
 * ref would be cleared by the departing copy — losing the element actually on screen.
 */
export interface LyricRows {
  line: HTMLElement | null
  translation: HTMLElement | null
  romanization: HTMLElement | null
}

/* ---- pan ----------------------------------------------------------------- */

/** How long a manual pan holds before the line follows the vocal again. */
export const PAN_HOLD_MS = 1800
/** Where the sung point sits across the card, leaving the rest of the line ahead. */
export const PAN_ANCHOR = 0.36

/** Stiffness of the follow spring, in Hz. */
const PAN_HZ = 3.1
const PAN_OMEGA = PAN_HZ * Math.PI * 2

export interface Spring {
  x: number
  v: number
}

/**
 * Advance one spring by `dt` seconds toward `target`.
 *
 * The closed-form critically damped spring keeps the same response across frame rates.
 *
 * A non-finite target or state is not recoverable by integration — `NaN`
 * propagates through every subsequent step, and a spring that is `NaN` never moves
 * again. That is not hypothetical: the pan's target derives from the sweep, and the
 * sweep is deliberately `NaN` between lines while it re-seeds. Recovering here means
 * a single bad frame parks the row instead of freezing it for the rest of the song.
 */
export function stepSpring(spring: Spring, target: number, dt: number): number {
  if (!Number.isFinite(target) || !Number.isFinite(spring.x) || !Number.isFinite(spring.v)) {
    if (!Number.isFinite(target))
      return spring.x
    spring.x = Number.isFinite(spring.x) ? spring.x : 0
    spring.v = 0
  }
  const offset = spring.x - target
  const carry = spring.v + PAN_OMEGA * offset
  const decay = Math.exp(-PAN_OMEGA * dt)
  spring.x = target + (offset + carry * dt) * decay
  spring.v = (spring.v - PAN_OMEGA * carry * dt) * decay
  // Rest is entered deliberately: a spring asymptote never quite arrives, and a row
  // that keeps writing a hundredth of a pixel forever keeps a compositor layer alive
  // for nothing.
  if (Math.abs(target - spring.x) < 0.02 && Math.abs(spring.v) < 0.5) {
    spring.x = target
    spring.v = 0
  }
  return spring.x
}

/**
 * Shift that keeps `anchor` (a point along the row) in view, or centres a short row.
 *
 * A row that already fits is centred; only an overflowing row takes the delta.
 */
export function contentShift(content: number, view: number, anchor: number): number {
  if (content <= view + 1)
    return (view - content) / 2
  const distance = content - view
  const travel = anchor - view * PAN_ANCHOR
  if (travel <= 0)
    return 0
  if (travel >= distance)
    return -distance

  // Ease into each limit with zero velocity at the edge and full speed on the straight section.
  const edge = Math.min(24, distance / 2)
  const fromEdge = Math.min(travel, distance - travel)
  if (fromEdge >= edge)
    return -travel
  const progress = fromEdge / edge
  const eased = fromEdge * progress * (2 - progress)
  return travel <= edge ? -eased : eased - distance
}

/** A drag's shift for one row, clamped to that row's own overflow. */
export function clampShift(base: number, delta: number, view: number, content: number): number {
  if (content <= view + 1)
    return (view - content) / 2
  const min = view - content
  return Math.min(0, Math.max(min, base + delta))
}

/** Opacity of a whole glyph as it travels out through the left edge. */
export function glyphExitOpacity(box: Box, shift: number): number {
  if (shift >= 0 || box.width <= 0)
    return 1
  const visibleEnd = box.left + box.width + shift
  // Fade over the glyph's own width, with extra room once the line has started moving.
  const fadeWidth = box.width + Math.min(box.width, -shift)
  const progress = Math.min(1, Math.max(0, visibleEnd / fadeWidth))
  return progress * progress * (3 - 2 * progress)
}

/**
 * The horizontal distance a wheel event asks for, in pixels.
 *
 * A vertical wheel with Shift held is a horizontal pan — the convention on every
 * desktop — while a plain vertical wheel over the card must be left alone so the
 * page above can still scroll it.
 */
export function wheelDelta(event: WheelEvent, rowWidth: number): number {
  const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY)
  const raw = horizontal ? event.deltaX : (event.shiftKey ? event.deltaY : 0)
  if (raw === 0)
    return 0
  if (event.deltaMode === 1)
    return raw * 16
  if (event.deltaMode === 2)
    return raw * rowWidth
  return raw
}

/* ---- sweep --------------------------------------------------------------- */

/**
 * How long the boundary takes to cross a word's margin.
 *
 * At 90ms this was five frames — long enough to avoid a single-frame teleport, short
 * enough that the eye still saw a step. Measured against the pan, which reads this
 * same value, a five-frame crossing put 0.15px of per-frame acceleration into the
 * row. Two hundred milliseconds crosses the nine-pixel gap as one continuous slide
 * and lets the pan ride it without a bump, while still arriving before the next word
 * is sung.
 */
export const GAP_GLIDE = 0.2

/**
 * A space belongs between words, not between glyphs.
 *
 * The tokenizer drops whitespace, so "我爱你 baby" would otherwise close up. CJK
 * stays tight; a mark stays attached to the note it was folded into. The gap is
 * margin: a trailing space inside an inline box collapses.
 */
export function hasGap(tokens: readonly LyricToken[], index: number): boolean {
  const token = tokens[index]
  const next = tokens[index + 1]
  if (!token || !next)
    return false
  if (token.script === 'symbol' || next.script === 'symbol')
    return false
  return !(token.script === 'cjk' && next.script === 'cjk')
}

/**
 * Where the voice currently is along the row, in pixels.
 *
 * The current token's window is walked by `progress`, so the boundary crosses each
 * word at a constant px/second — and because the letters inside a word are laid out
 * proportionally, it crosses a wide letter slower than a narrow one for free. That is
 * the whole "advance by width, not by count" requirement: there is no per-language
 * arithmetic anywhere, only a pixel position.
 */
export function sweepAt(head: LyricPlayhead, tokenBoxes: readonly Box[]): number {
  const token = tokenBoxes[head.token]
  if (!token)
    return 0
  const into = head.revealing ? head.progress : 1
  return token.left + token.width * into
}

/* ---- arc ----------------------------------------------------------------- */

/**
 * Half-width of the arc, in em of the lyric type.
 *
 * This is what decides whether the effect reads as an *arc* or as a highlight. At
 * 1.3em the wave could only ever lean on two glyphs — one bright letter with a
 * neighbour slightly higher — and the eye reads that as a marker, not a curve. At
 * 3.4em a typical Latin word puts seven glyphs on one continuous slope
 * (0.04 / 0.32 / 0.77 / 1 / 0.77 / 0.32 / 0.04), which is the shape that reads as a
 * line bending. A Han character still owns the crest alone.
 */
export const ARC_RADIUS_EM = 3.4

/**
 * How tall the crest stands, as a fraction of the type size.
 *
 * The letters on the crest are not only lifted, they are *bigger*. A pure translate
 * looks like the line was pushed up; a size difference looks like the line is curving
 * toward the listener, which is what the wave is meant to say. Size and lift are
 * driven by the same number, so a heavy syllable grows and rises together and a light
 * one does neither — a crest that rose without growing read as a bulge.
 *
 * The pair is budgeted against the row's clip box: at a full weight of 3 the lift is
 * 3 × 0.062 ≈ 0.19em and the swell grows the glyph ~0.17em above its origin, so
 * `.qp-lyrics-line` pads 0.44em to clear the crest.
 */
export const CREST_RISE_EM = 0.062
/** How much the crest glyph grows per unit of rise. Peaks near 17% at weight 3. */
export const CREST_SCALE = 0.055

/**
 * How far one glyph rides up the arc, 0..1, from where the voice is.
 *
 * A raised cosine centred on the sweep, then sharpened. The raw cosine is too
 * flat-topped — the peak glyph and its two neighbours all sit near 1, and a row of
 * letters at the same height reads as a ledge, not a curve. Raising it to a power
 * keeps 0 and 1 where they are and pulls everything between down, so the peak stands
 * out and the shoulders fall away visibly. That difference in height from glyph to
 * glyph *is* the arc; a uniform plateau is not.
 *
 * The distance is measured to each glyph's centre rather than its left edge, or every
 * letter would be half a step behind the one before it.
 */
export function arcAt(sweep: number, box: Box, radius: number): number {
  const distance = Math.abs(box.left + box.width / 2 - sweep)
  if (distance >= radius)
    return 0
  // 1.4 rather than a sharpening power: with the radius opened up to 3.4em, a steeper
  // curve would put the shoulders back on the floor and turn the arc into the
  // single-glyph bump it used to be. This exponent is what makes the neighbours sit at
  // 0.77 / 0.32 instead of 0.9 / 0.5 — a slope the eye reads as continuous, without
  // the flat top a raw cosine gives.
  const curve = 0.5 + 0.5 * Math.cos((distance / radius) * Math.PI)
  return curve ** 1.4
}

/**
 * A syllable's weight as a crest amplitude, 0.82..1.
 *
 * Squashed rather than passed through: using the weight directly makes the whole line
 * pump, because a lyric alternates stressed and unstressed words and the peak height
 * would swing over a 0.7–3.0 range once per word. The curve is deliberately flat in
 * the middle so ordinary unstressed syllables all land at about the same height and
 * only a genuinely held note stands above them.
 */
export function crestWeight(weight: number): number {
  const normalised = Math.min(1, Math.max(0, (weight - 0.7) / 1.3))
  return 0.82 + 0.18 * normalised
}

/**
 * One glyph's spring toward its arc target.
 *
 * Two rates, and the pair is what makes the wave feel pulled rather than driven: a
 * glyph rises on a stiffer spring and falls on a sloppier one, so the crest arrives
 * with the voice and then relaxes behind it. A single symmetric spring made the whole
 * hump look like a rigid stamp sliding across the line.
 *
 * Both rates came down sharply from 4.6 / 3.0 and then again from 3.3 / 2.5. The
 * reason is measured rather than aesthetic: what reads as a shiver is not the wave's
 * *speed*, it is its frame-to-frame acceleration, and that scales with the square of
 * the spring's frequency. Running the same sweep through a 3.3 Hz glyph gave 0.036px
 * of per-frame acceleration; at 2.2 Hz it is 0.021 — a 42% reduction in the shake,
 * with the wave still crossing a word well inside a syllable. A stiffer spring is
 * what makes a line look *busy*: every glyph arrives and stops independently, so the
 * eye sees a hundred small settle points per line instead of one travelling wave.
 *
 * The asymmetry stays because it is what makes the crest trail the voice by a visible
 * amount rather than snapping onto it.
 */
const RISE_HZ = 2.2
const FALL_HZ = 1.8
const GLYPH_ZETA = 0.99

export function stepGlyph(rise: number, speed: number, target: number, dt: number): [number, number] {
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
  // Arriving is a decision, not an asymptote: a spring that never quite reaches rest
  // keeps writing a hundredth of a pixel forever, which keeps every glyph in a fresh
  // compositor layer for the whole song.
  if (Math.abs(target - x) < 0.002 && Math.abs(v) < 0.04) {
    x = target
    v = 0
  }
  return [x, v]
}

/* ---- fill ---------------------------------------------------------------- */

/**
 * Half-width of the soft edge, in em of the lyric type at the default size.
 *
 * Small on purpose: this is the difference between a wipe and a moving band of light.
 * The face is 600-weight at lyric size, so a couple of pixels already reads as a
 * gradient, and anything wider starts to look like the word is being *tinted* rather
 * than being sung.
 *
 * Expressed in em rather than pixels so the edge keeps the same optical width as the
 * type grows: a 4.5px feather is a fifth of a glyph at 18px and a fifteenth at 64px,
 * which made the same line look sharply wiped when small and hazy when large.
 */
const FEATHER_EM = 0.13

/**
 * How far the sweep has crossed one glyph, and how soft its edge should be.
 *
 * The feather is only applied to the one glyph the boundary is actually crossing; a
 * glyph wholly behind it is solid sung and one wholly ahead is solid rest. Feathering
 * every glyph would give every letter a fading right edge, which reads as a row of
 * separate highlights instead of one line being filled.
 *
 * The feather is expressed in the same percentages the boundary is, so it scales with
 * the glyph: a fixed em would be huge on a narrow `i` and tiny on a wide Han
 * character, while a proportion keeps the soft edge the same *optical* width at 18px
 * and at 64px.
 */
export function glyphFill(sweep: number, box: Box, em: number): { fill: string, feather: string } {
  if (box.width <= 0)
    return { fill: sweep >= box.left ? '100%' : '0%', feather: '0px' }
  if (sweep >= box.left + box.width)
    return { fill: '100%', feather: '0px' }
  if (sweep <= box.left)
    return { fill: '0%', feather: '0px' }
  const percent = ((sweep - box.left) / box.width) * 100
  const feather = Math.min(50, (FEATHER_EM * (em / 34) / box.width) * 100)
  return { fill: `${Math.round(percent * 10) / 10}%`, feather: `${Math.round(feather * 10) / 10}%` }
}

/* ---- breath -------------------------------------------------------------- */

/**
 * What the line looks like at this instant of the voice, 0..1 each.
 *
 * Apple's lyric view never leaves the current line flat, but it is never busy
 * either: the words do the moving, and the whole line only *breathes* under them — a
 * slow rise and fall, far slower than the syllables going by.
 *
 * That slowness is the whole design. Driving the bloom from each token's progress
 * looks right on a ballad and strobes on anything faster: a chorus lands two words a
 * second, and a pulse per word becomes a flicker at exactly the frequency the eye is
 * most sensitive to. So the breath runs off the song's clock instead, at a period of
 * a few seconds, and stays legible at any tempo because it never resets when a word
 * lands.
 */
export interface Breath {
  /** How much of the white bloom is on, 0..1. */
  glow: number
  /** How far the line is floating above its own baseline, 0..1. */
  lift: number
}

/**
 * One breath, in seconds.
 *
 * Slow on purpose — 3.6s is about two relaxed breaths a lyric line, and it is far
 * enough from any singing tempo that it reads as the card being alive rather than as
 * the card reacting to a beat.
 */
const BREATH_PERIOD = 3.6

export const NO_BREATH: Breath = { glow: 0, lift: 0 }

export function breath(head: LyricPlayhead, seconds: number): Breath {
  if (!head.frame)
    return NO_BREATH
  // A cosine on the song's own clock, not on the line's. Tying it to the line would
  // restart the breath at every line change — the line would jump to the bottom of a
  // new cycle the moment it appears, which reads as a hiccup right where the listener
  // is looking. One continuous wave across the whole track means the card simply
  // keeps breathing while its words change.
  const wave = 0.5 - 0.5 * Math.cos((seconds / BREATH_PERIOD) * Math.PI * 2)
  if (head.phase === 'revealing')
    return { glow: 0.36 + 0.3 * wave, lift: wave }
  if (head.phase === 'holding') {
    // The words are done and the band is holding the note. The breath does not stop —
    // a line that freezes the instant it finishes looks switched off — it just gets
    // quieter and shorter, so the finished line sits there calmly while the card is
    // still alive under it.
    return { glow: 0.3 + 0.16 * wave, lift: wave * 0.45 }
  }
  return NO_BREATH
}
