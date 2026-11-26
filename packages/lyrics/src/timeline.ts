/**
 * Turning provider timestamps into an animation plan.
 *
 * Every provider ships line-level LRC: one number saying when each line
 * *starts*, and nothing saying when it ends, how fast it is sung, or how long
 * the band holds the last note. Apple Music's lyric view looks effortless
 * because it never guesses any of those from the clock — it derives them from
 * the words and from the shape of the whole sheet.
 *
 * This module does the same, in three passes:
 *
 * 1. **Per line**, weigh the text ({@link weighLyric}): syllables sung, plus the
 *    breaths its punctuation asks for. "晚安" is two beats, "Goodnight" is two,
 *    "Goodnight……" is nearly three — which a character count gets wrong every
 *    time, and why Chinese and English lines drift apart when the same seconds
 *    are divided by character count.
 * 2. **Across the song**, measure the delivery rate from the timestamps
 *    themselves. Each line's slot divided by its weight estimates
 *    seconds-per-beat, but a slot is an upper bound — it holds the words *and*
 *    however long the band held the note — so the estimate is taken from the
 *    tightest lines, which had no room to hold anything. A chorus is then
 *    allowed to run slightly ahead of its verse neighbours.
 * 3. **Per line again**, compare what the words need against the time actually
 *    available. If they fit, the words finish and the remainder is `hold`: the
 *    animated pause where nothing moves and the finished line simply breathes.
 *    If they do not fit (a rapid line, or a timestamp the platform rounded
 *    tight), the reveal compresses to the slot rather than overlapping the next
 *    line.
 *
 * The output is descriptive, not prescriptive: it says when each token lights
 * up and how long the pause after it lasts, and leaves the actual scaling,
 * fading, and scrolling to the renderer.
 */

import type { LyricScript, LyricToken } from './script'
import { tokenizeLyric, weighLyric } from './script'

/**
 * One timed line, as the providers hand it over.
 *
 * Deliberately structural rather than importing the providers package, so the
 * lyrics layer keeps its own vocabulary and stays testable on its own. Every
 * provider's `LyricLine` satisfies this shape.
 */
export interface LyricSourceLine {
  /** Line start, in seconds from the top of the track. */
  time: number
  text: string
  /** A translation sharing this line's timestamp, when the provider ships one. */
  translation?: string | null
}

/** One token's reveal window, in seconds from the top of the track. */
export interface LyricTokenFrame extends LyricToken {
  /** When this token begins to light up. */
  at: number
  /**
   * When this token is fully revealed.
   *
   * Every token stays on screen afterwards; this is a reveal end, not a hide.
   */
  until: number
}

/** How a frame behaves, so a renderer can pick a look without re-reading text. */
export type LyricFrameKind =
  /** Sung words: `tokens` is what the reveal drives. */
  | 'line'
  /** No singable text ("♪", "……", an empty translation slot): nothing to reveal. */
  | 'interlude'

/** One line's whole animation plan. */
export interface LyricFrame {
  /** Position in the plan, so a renderer can compare against its own state. */
  index: number
  /** Line start, in seconds. Always the provider's own timestamp, never a guess. */
  start: number
  /**
   * When the last token finished revealing.
   *
   * Equals `start` for an interlude. The line stays on screen past this point;
   * that is what {@link hold} describes.
   */
  end: number
  /**
   * When the next line takes over — the next frame's start, or the end of the
   * track when the caller supplied its length.
   */
  until: number
  /**
   * Seconds between the words finishing and the next line starting.
   *
   * This is the animated pause: the amount of time a finished line sits still
   * before the view moves on. Zero means the song runs straight into the next
   * line; a large value is a held note or an instrumental break.
   */
  hold: number
  /**
   * Whether {@link hold} is long enough to read as an instrumental break rather
   * than a breath between lines.
   *
   * A renderer typically keeps the last line visible and pulses a "•••"
   * indicator during a rest, instead of waiting on a line that is already done.
   */
  rest: boolean
  kind: LyricFrameKind
  text: string
  translation: string | null
  script: LyricScript
  /** Reveal windows, in order. Empty for an interlude. */
  tokens: LyricTokenFrame[]
}

/** The animation plan for one track. */
export interface LyricTimeline {
  /**
   * The song's delivery rate in beats (syllables) per second.
   *
   * Exposed because it is the one number that explains the plan — a diagnostic
   * shows it, and a caller tuning {@link LyricTimingOptions.rate} compares to it.
   */
  rate: number
  /** Frames in start order. */
  frames: LyricFrame[]
  /** Seconds of instrumental intro before the first line; 0 when it opens singing. */
  lead: number
  /**
   * Index of the frame on screen at `time`, or -1 before the first line.
   *
   * In a gap the answer is the line that just finished, not the one coming up,
   * because that is what a lyric view is still showing — the completed line sits
   * there during its {@link LyricFrame.hold}.
   */
  frameAt(time: number): number
  /**
   * Everything a renderer needs for one instant: the line on screen, which
   * token has landed last, and whether the view is mid-reveal or in its pause.
   *
   * This is the call a `requestAnimationFrame` loop makes. Splitting it out of
   * {@link frameAt} keeps that loop free of comparisons against three different
   * timestamps, and makes "is this an animated pause or still singing?" a single
   * boolean the renderer cannot get wrong.
   */
  stateAt(time: number): LyricPlayhead
}

/** What the lyric view is doing at one instant. */
export interface LyricPlayhead {
  /** The line on screen, or null before the first one starts. */
  frame: LyricFrame | null
  /** Index of the last token that has landed, or -1 when none has yet. */
  token: number
  /** True while tokens are still arriving — the line is being sung. */
  revealing: boolean
  /**
   * True after the words finished but before the next line begins.
   *
   * The animated pause: the finished line is on screen, nothing is arriving,
   * and there is still time to spend. A renderer shows a breathing indicator
   * here rather than a static line.
   */
  holding: boolean
}

export interface LyricTimingOptions {
  /**
   * Track length in seconds, when known.
   *
   * Only used to give the final line an `until` instead of leaving it open, so
   * a lyric view holds the last line to the end of the song rather than
   * scrolling it away the instant it is sung.
   */
  duration?: number | null
  /**
   * Force the delivery rate, in beats per second.
   *
   * Leave it out to measure the song; pass it to preview a lyric sheet whose
   * timestamps are known to be unreliable, or to hold several songs to one
   * tempo.
   */
  rate?: number
  /** Shortest a line's reveal may be, in seconds. Default 0.45. */
  minLine?: number
  /**
   * How far a line's tempo may drift from the song's own, in neighbours.
   *
   * Zero measures the whole song at one rate; larger values let a chorus
   * outrun its verses. Default 3 either side, blended 60/40 toward local.
   */
  localWindow?: number
  /**
   * Hold length that counts as an instrumental break, in seconds. Default 4.
   *
   * Four seconds is longer than any breath between two sung lines and shorter
   * than a solo section.
   */
  restAt?: number
}

/**
 * A slot longer than this is treated as an instrumental break rather than as
 * evidence of a slow line, so one solo does not drag the whole song's tempo.
 */
const BREAK_SLOT = 16

/** Bounds on the measured rate, in seconds per beat. */
const SLOWEST_BEAT = 0.62
const QUICKEST_BEAT = 0.12

/** Fallback when a sheet has no usable pair to measure: ~4.5 syllables/second. */
const ASSUMED_BEAT = 0.22

/**
 * Lyric lines that describe the song rather than sing it.
 *
 * Every provider's track opens with a credits block (`作词：…`, `Producer: …`).
 * The lines are short and evenly spaced, so they pull a measured tempo fast, and
 * they are not performed, so they should not be revealed at all. Mirrors the
 * filter the providers package applies when deriving a chorus point.
 */
const CREDIT_LINE = /^(?:作词|作曲|编曲|制作人?|词|曲|混音|录音|录音师|吉他|贝斯|鼓|和声|合声|合音|演唱|监制|出品人?|发行|母带|统筹|弦乐|钢琴|策划|OP|SP|Producer|Composer|Lyricist|Arranger|Mixing|Mastering)\s*[:：]/i

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * A low quantile, which is what an uncontaminated tempo estimate needs.
 *
 * Every sample here is `slot / weight`, and every slot is inflated by however
 * long the band held the note. So the *median* of a set of samples describes
 * "singing plus holding" — the thing to avoid — while a low quantile describes
 * the lines that had no room to hold at all. `q` is 0..1.
 */
function quantile(values: readonly number[], q: number): number {
  if (values.length === 0)
    return Number.NaN
  const sorted = [...values].sort((left, right) => left - right)
  const index = clamp(Math.floor((sorted.length - 1) * q), 0, sorted.length - 1)
  return sorted[index]!
}

/** A line that survived cleanup, with its text weight already measured. */
interface Prepared {
  start: number
  text: string
  translation: string | null
  script: LyricScript
  weight: number
  singable: boolean
}

/**
 * Cleans a provider sheet into ordered, deduplicated, singable-or-not lines.
 *
 * Sorting is not defensive programming: providers merge original and
 * translation tracks by timestamp, and a translation-only line can arrive with
 * the same time as its original. Same-time duplicates keep the first (the one
 * that actually has words) so a line is never revealed twice.
 */
function prepare(lines: readonly LyricSourceLine[]): Prepared[] {
  const ordered = lines
    .filter(line => Number.isFinite(line.time) && line.time >= 0)
    .slice()
    .sort((left, right) => left.time - right.time)

  const prepared: Prepared[] = []
  for (const line of ordered) {
    const text = line.text.trim()
    const translation = line.translation?.trim() || null
    if (!text && !translation)
      continue
    if (text && CREDIT_LINE.test(text))
      continue

    const previous = prepared.at(-1)
    if (previous && Math.abs(previous.start - line.time) < 0.001) {
      // Keep the words, fill in the translation the duplicate carried.
      if (!previous.translation)
        previous.translation = translation
      continue
    }

    const weight = weighLyric(text)
    prepared.push({
      start: line.time,
      text,
      translation,
      script: weight.script,
      weight: weight.weight,
      singable: weight.syllables > 0,
    })
  }
  return prepared
}

/**
 * The measured tempo plus the per-line paces derived from it.
 *
 * `beat` is the tempo itself in seconds per beat, kept alongside the paces
 * because the paces are blended toward local neighbourhoods and so are not a
 * faithful report of the song's delivery. A caller asking "how fast is this
 * song?" wants `beat`, not the mean of the blends.
 */
interface Tempo {
  beat: number
  paces: number[]
}

/**
 * Measures seconds-per-beat for each line, from the spaces between the lines.
 *
 * The key decision is that a line's slot is an *upper bound* on its delivery,
 * not the delivery itself: a slot contains the words plus however long the band
 * held the last note. Dividing a whole slot by its weight therefore reports the
 * tempo of a song where nobody ever pauses — and then every planned line fills
 * its slot exactly, `hold` collapses to zero everywhere, and the view has no
 * pauses to animate. That is the failure this function exists to avoid.
 *
 * So the tempo is measured from the *tightest* lines, the ones with the least
 * room to spare. A low quantile of slot-per-beat is the line that had to be
 * sung at full speed, which is the best available estimate of how fast this
 * singer actually delivers. Breaks never enter the sample at all (their slots
 * are too long to be a line's), and a slower line's leftover time then
 * correctly becomes its hold.
 *
 * Finally each line is pulled toward its own neighbourhood, because a chorus is
 * genuinely faster than the verse before it and one song-wide number would make
 * the reveal lag through it.
 */
function measurePace(
  prepared: readonly Prepared[],
  slots: readonly (number | null)[],
  localWindow: number,
): Tempo {
  const samples: Array<number | null> = prepared.map((line, index) => {
    const slot = slots[index]
    if (!line.singable || slot === null || slot <= 0 || slot > BREAK_SLOT)
      return null
    return slot / line.weight
  })

  const settled = (beat: number): Tempo => ({
    beat,
    paces: prepared.map(() => beat),
  })

  const usable = samples.filter((sample): sample is number => sample !== null)
  if (usable.length === 0)
    return settled(clamp(ASSUMED_BEAT, QUICKEST_BEAT, SLOWEST_BEAT))

  // The tightest fifth of lines is the floor: the singer had no room to hold
  // anything there, so that ratio *is* the delivery rate rather than a mix of
  // delivery and a held note. A quantile rather than a minimum, because one
  // timestamp the platform rounded a hair tight would otherwise set the tempo
  // for the whole song.
  const beat = clamp(quantile(usable, 0.2), QUICKEST_BEAT, SLOWEST_BEAT)

  const paces = prepared.map((_, index) => {
    const nearby: number[] = []
    const window = Math.max(0, localWindow)
    for (let offset = -window; offset <= window; offset += 1) {
      const cursor = index + offset
      if (cursor < 0 || cursor >= samples.length)
        continue
      const sample = samples[cursor]!
      if (sample !== null)
        nearby.push(sample)
    }
    // The neighbourhood speaks through its own tightest lines, for the same
    // reason the global estimate does — a run of held notes would otherwise
    // report a tempo nobody is singing at. Capped just above the floor too: a
    // squeezed line is the one thing the floor already corrected for.
    const local = nearby.length >= 3
      ? clamp(quantile(nearby, 0.25), QUICKEST_BEAT, SLOWEST_BEAT)
      : beat
    const blended = beat * 0.6 + Math.min(local, beat * 1.25) * 0.4
    return clamp(blended, QUICKEST_BEAT, SLOWEST_BEAT)
  })

  return { beat, paces }
}

/**
 * Distributes a line's reveal across its tokens, with each pause performed as
 * stillness.
 *
 * Each token gets a reveal window sized to its sung weight and then a gap sized
 * to its punctuation. That is the whole difference between a karaoke wipe and
 * Apple Music's reading: after a comma the view does not slow the next word
 * down, it stops — the word lands, the line waits a beat, then the next word
 * arrives. The final token's pause is the line's held tail.
 *
 * The gaps are part of `span` rather than added to it, so a line never reveals
 * past the timestamp of the next one; a tight line simply has its pauses
 * compressed along with everything else.
 */
function reveal(
  tokens: readonly LyricToken[],
  start: number,
  span: number,
): LyricTokenFrame[] {
  const total = tokens.reduce((sum, token) => sum + token.weight + token.pause, 0)
  if (total <= 0)
    return tokens.map(token => ({ ...token, at: start, until: start }))

  let cursor = 0
  return tokens.map((token) => {
    const at = start + (span * cursor) / total
    cursor += token.weight
    const until = start + (span * cursor) / total
    cursor += token.pause
    return { ...token, at, until }
  })
}

/**
 * Plans a whole lyric sheet: line windows, per-token reveal, and every pause.
 *
 * The result is deterministic and dependency-free — same input, same plan — so
 * it can be computed in a worker, cached by track id, or asserted in a test.
 */
export function timelineFromLyrics(
  lines: readonly LyricSourceLine[],
  options: LyricTimingOptions = {},
): LyricTimeline {
  const minLine = options.minLine ?? 0.45
  const localWindow = options.localWindow ?? 3
  const restAt = options.restAt ?? 4
  const duration = options.duration && options.duration > 0 ? options.duration : null

  const prepared = prepare(lines)
  if (prepared.length === 0) {
    return {
      rate: 1 / ASSUMED_BEAT,
      frames: [],
      lead: 0,
      frameAt: () => -1,
      stateAt: () => ({ frame: null, token: -1, revealing: false, holding: false }),
    }
  }

  // The time each line has before the next one starts. The last line is open
  // unless the caller knows the track length, which is exactly when `until` on
  // the final frame can be answered honestly.
  const slots = prepared.map((line, index) => {
    const next = prepared[index + 1]
    if (next)
      return next.start - line.start
    return duration !== null ? duration - line.start : null
  })

  const forcedRate = options.rate
  const tempo: Tempo = forcedRate
    ? { beat: 1 / forcedRate, paces: prepared.map(() => clamp(1 / forcedRate, QUICKEST_BEAT, SLOWEST_BEAT)) }
    : measurePace(prepared, slots, localWindow)
  const paces = tempo.paces

  const frames: LyricFrame[] = prepared.map((line, index) => {
    const slot = slots[index] ?? null
    const tokens = line.singable ? tokenizeLyric(line.text) : []
    const until = slot === null ? null : line.start + slot

    // What the words need at this line's pace, bounded by both ends: never
    // shorter than a legible reveal, never longer than the slot it has.
    const pace = paces[index]!
    const wanted = Math.max(line.weight * pace, line.singable ? minLine : 0)
    const span = until === null ? wanted : Math.min(wanted, Math.max(until - line.start, 0))

    const frame: LyricFrame = {
      index,
      start: line.start,
      end: line.start + span,
      until: until ?? line.start + span,
      hold: 0,
      rest: false,
      kind: line.singable ? 'line' : 'interlude',
      text: line.text,
      translation: line.translation,
      script: line.script,
      tokens: reveal(tokens, line.start, span),
    }
    frame.hold = Math.max(0, frame.until - frame.end)
    frame.rest = frame.hold >= restAt
    return frame
  })

  // The song's delivery rate: the measured tempo, or the caller's own when one
  // was forced. Never the mean of the per-line paces — those are blended toward
  // local neighbourhoods, so their average describes the blend rather than the
  // song.
  const rate = forcedRate ?? 1 / tempo.beat

  /** The last frame that has started, or -1 before the first line. */
  function frameIndexAt(time: number): number {
    // Binary search, because this runs on every animation frame.
    let low = 0
    let high = frames.length - 1
    let found = -1
    while (low <= high) {
      const middle = (low + high) >> 1
      if (frames[middle]!.start <= time) {
        found = middle
        low = middle + 1
      }
      else {
        high = middle - 1
      }
    }
    return found
  }

  return {
    rate,
    frames,
    lead: frames[0]!.start,
    frameAt(time: number) {
      // In a gap the answer is the line that just finished rather than the one
      // coming up: that is what a lyric view is still showing during the hold.
      return frameIndexAt(time)
    },
    stateAt(time: number) {
      const index = frameIndexAt(time)
      if (index < 0) {
        return { frame: null, token: -1, revealing: false, holding: false }
      }
      const frame = frames[index]!
      let token = -1
      for (let cursor = 0; cursor < frame.tokens.length; cursor += 1) {
        if (frame.tokens[cursor]!.until <= time) {
          token = cursor
          continue
        }
        break
      }
      return {
        frame,
        token,
        // Mid-reveal: the line is still being sung, not yet held.
        revealing: time < frame.end,
        // A pause the view should animate: the words are done and there is
        // still time before the next line.
        holding: time >= frame.end && time < frame.until,
      }
    },
  }
}
