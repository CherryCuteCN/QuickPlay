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
 * One word the platform timed itself.
 *
 * Deliberately structural, like {@link LyricSourceLine}: any provider that ships
 * word timings can satisfy this without the lyrics package knowing which
 * platform it came from.
 */
export interface LyricSourceWord {
  text: string
  /** Start, in seconds from the top of the track. */
  start: number
  /** End, in seconds. Equal to `start` when the platform gave no duration. */
  end: number
}

/**
 * One timed line, as it crosses into the timing model.
 *
 * Structural on purpose — it names only the fields the planner reads — but the
 * neutral sheet every provider now answers with (`LyricLine` in
 * `@quickplay/providers`) satisfies it exactly, so no adapter stands between the
 * reader and the view.
 *
 * `words` is the difference between two plans. When a provider ships the
 * performance — QQ's word-timed sheet does — the reveal replays it, and nothing
 * below has to estimate how the line is sung. When it does not, the line's
 * rhythm is planned from its text and the song's own tempo, which is what
 * {@link LyricTimingOptions.rate} exists to tune.
 */
export interface LyricSourceLine {
  /** Line start, in seconds from the top of the track. */
  time: number
  text: string
  /** A translation sharing this line's timestamp, when the provider ships one. */
  translation?: string | null
  /**
   * Line end, in seconds, when the platform declared one.
   *
   * Only meaningful for a line with no words: a worded line's end is its last
   * word's, and the sheet's own line duration is then the held note after it.
   */
  end?: number | null
  /**
   * Word-level timings, in order, when the platform shipped them.
   *
   * Absent or empty means "line starts only" — the common case for LRC.
   */
  words?: readonly LyricSourceWord[]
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

/**
 * What the view is doing at one instant.
 *
 * Apple Music's lyric view is three distinct looks, not one with a pause in it,
 * and the difference is what makes it feel scored rather than timed:
 *
 * - `revealing` — words are arriving; the fill sweeps across the line.
 * - `holding` — the line is complete and stays put for a beat. This is the
 *   brief silence after a phrase, and the line is still the subject.
 * - `dots` — the gap ran long, the finished line has left, and the view shows a
 *   pulsing indicator instead. Instrumental breaks and outros land here; a
 *   renderer that only knows "not singing" would leave a dead line on screen
 *   for the whole solo.
 */
export type LyricPhase = 'revealing' | 'holding' | 'dots'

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
  /**
   * Seconds into the pause before the view stops showing this line.
   *
   * Apple Music does not hold a finished line for the whole gap: it keeps the
   * line for a beat, then dissolves to the pulsing indicator. Splitting the
   * pause at this point is what makes a long break read as an interlude rather
   * than as a stalled lyric. Equals `until` when the pause is short enough to
   * hold throughout, so a renderer cannot get the boundary wrong.
   */
  dotsAt: number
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
  /**
   * The three-way answer, which is what a renderer should branch on.
   *
   * `revealing` and `holding` are kept as the two booleans they always were —
   * most views only care about those — but `dots` is the third state, and it is
   * not a kind of holding: the line is gone and an indicator is on screen.
   */
  phase: LyricPhase
  /**
   * How far into the current token's reveal we are, 0..1.
   *
   * This is what makes the fill continuous rather than stepped. Apple Music
   * sweeps a gradient across a word as it is sung; a renderer that only knows
   * "token landed / not yet" can only colour whole glyphs, which reads as a
   * karaoke machine. Multiply by the token's weight to know how much of the
   * word is filled. `0` when no token is in flight.
   */
  progress: number
  /**
   * How much of the whole line is filled, 0..1, weighted by syllables.
   *
   * The single-line fallback for a renderer that fills a line as one run of
   * text instead of per token. Reaches exactly 1 at {@link LyricFrame.end}.
   */
  fill: number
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
  /**
   * How long a finished line stays on screen before the view dissolves to the
   * pulsing indicator, in seconds. Default 1.6.
   *
   * Apple Music keeps the line just long enough to be read and then clears it —
   * holding a completed line through a whole solo is what makes a lyric view
   * feel stuck. Only applies once the pause outlasts it; a shorter pause shows
   * the line throughout.
   */
  lingering?: number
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
  /**
   * The line's own end, when the platform declared one.
   *
   * A worded line's sheet gives both a line span and per-word spans; the span is
   * kept because the tail of it — after the last word — is a held note, and
   * dropping it would pull the next line's `until` forward.
   */
  end: number | null
  /**
   * Word timings the platform shipped, already cleaned.
   *
   * Empty is the ordinary LRC case and switches the whole plan for this line
   * over to estimation. Non-empty means nothing about this line is guessed.
   */
  words: LyricSourceWord[]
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
      // A duplicate can be the richer of the two — the provider sometimes ships
      // the same line twice, once with word timings and once without.
      if (previous.words.length === 0 && line.words && line.words.length > 0)
        previous.words = cleanWords(line.words, line.time)
      continue
    }

    const weight = weighLyric(text)
    const words = line.words ? cleanWords(line.words, line.time) : []
    prepared.push({
      start: line.time,
      text,
      translation,
      script: weight.script,
      weight: weight.weight,
      singable: weight.syllables > 0,
      end: finiteOrNull(line.end),
      words,
    })
  }
  return prepared
}

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Drops the timings that cannot be drawn and clamps the rest to the track.
 *
 * A word before its own line, or after the sheet's end, is a rounding artefact
 * of the platform's encoder rather than something to render. Keeping the order
 * monotonic is what stops the fill from sweeping backwards mid-line, which reads
 * as a glitch on every repetition.
 */
function cleanWords(words: readonly LyricSourceWord[], lineStart: number): LyricSourceWord[] {
  const out: LyricSourceWord[] = []
  let floor = lineStart
  for (const word of words) {
    const text = word.text.trim()
    if (!text || !Number.isFinite(word.start) || !Number.isFinite(word.end))
      continue
    const start = Math.max(floor, word.start)
    const end = Math.max(start, word.end)
    out.push({ text: word.text, start, end })
    floor = start
  }
  return out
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
    if (!line.singable || line.weight <= 0)
      return null
    // A timed line measures the tempo itself: the sheet says exactly when the
    // words start and stop, so the ratio is delivery with no hold folded in.
    // This is a strictly better sample than the slot arithmetic below, which is
    // why the estimated path gets more accurate the more of a sheet is timed.
    if (line.words.length > 0)
      return (line.words.at(-1)!.end - line.start) / line.weight
    const slot = slots[index]
    if (slot === null || slot <= 0 || slot > BREAK_SLOT)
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
 * Two plans come out of this function and they are not variants of each other:
 *
 * - **Timed** — the platform shipped a window per word, so the reveal *is* those
 *   windows. Nothing is estimated, no punctuation is re-priced, and the sheet's
 *   own silences are kept as silence because each word stops where the platform
 *   said it stops. This is the plan a word-timed sheet exists for.
 * - **Estimated** — line starts only, so each token gets a reveal window sized to
 *   its sung weight and then a gap sized to its punctuation.
 *
 * The estimated path is the whole difference between a karaoke wipe and Apple
 * Music's reading: after a comma the view does not slow the next word down, it
 * stops — the word lands, the line waits a beat, then the next word arrives. The
 * final token's pause is the line's held tail, and the gaps are part of `span`
 * rather than added to it, so a line never reveals past the timestamp of the next
 * one; a tight line simply has its pauses compressed along with everything else.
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
 * Lines the platform's own word windows up with the tokens a renderer draws.
 *
 * The two lists are not the same list. A timed sheet splits by its own rules —
 * `Is ` and `it ` arrive as separate words with the space attached, karaoke-style
 * — while the renderer draws what a reader sees, which is a word per token and a
 * gap between words rather than a trailing space. So each platform word is
 * matched to the token whose text it starts, and a word that a token only
 * *starts* (a sheet splitting a token in two) keeps the last window it touched.
 *
 * The result is one window per token, in token order, each covering the platform
 * words it accounts for. A token the sheet never timed collapses to a zero-length
 * window at the previous word's end, which draws as a word that appears with the
 * one before it — the honest reading of a sheet that skipped it.
 */
function alignWords(
  tokens: readonly LyricToken[],
  words: readonly LyricSourceWord[],
  start: number,
): LyricTokenFrame[] {
  const frames: LyricTokenFrame[] = []
  let cursor = 0

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!
    // Whitespace is not a beat; the renderer supplies the gaps between words,
    // so the sheet's own spacing is dropped from the comparison.
    const key = tokenKey(token.text)
    let first: LyricSourceWord | null = null
    let last: LyricSourceWord | null = null
    let matched = 0

    // Words are consumed from where the previous token stopped, so a sheet that
    // splits one drawn word across several markers ("Wan" + "derlust") still
    // yields one window for "Wanderlust". A marker has to continue the current
    // token from exactly where the last one ended; anything else belongs to a
    // later token, or to nothing.
    while (cursor < words.length && matched < key.length) {
      const word = words[cursor]!
      const wordKey = tokenKey(word.text)
      if (wordKey.length === 0) {
        cursor += 1
        continue
      }
      if (!key.startsWith(wordKey, matched))
        break
      first ??= word
      last = word
      matched += wordKey.length
      cursor += 1
    }

    // A token the sheet never timed lands with the word before it rather than
    // disappearing: a zero-length window draws the glyph already lit, which is
    // the honest reading of a sheet that skipped it.
    const previous = frames.at(-1)
    const at = first ? first.start : (previous ? previous.until : start)
    const until = last ? last.end : at
    frames.push({ ...token, at, until: Math.max(at, until) })
  }

  // A line whose words do not line up with its tokens at all — a translation
  // slot, a sheet written in a different normalisation — falls back rather than
  // rendering a line of simultaneous words.
  if (frames.length > 0 && frames.every(frame => frame.until <= frame.at))
    return []
  return frames
}

/** Text as it should be compared: whitespace out, case folded. */
function tokenKey(text: string): string {
  return text.replace(/\s+/gu, '').toLowerCase()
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
  const lingering = options.lingering ?? 1.6
  const duration = options.duration && options.duration > 0 ? options.duration : null

  const prepared = prepare(lines)
  if (prepared.length === 0) {
    return {
      rate: 1 / ASSUMED_BEAT,
      frames: [],
      lead: 0,
      frameAt: () => -1,
      stateAt: () => idle(),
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

    // A timed line is replayed, not planned: the sheet already says when every
    // word lands and stops, so the line's end is its last word's end and there
    // is nothing left to estimate. This is the branch a word-timed sheet exists
    // for, and it is checked first so no amount of tempo reasoning can override
    // a performance the platform actually measured.
    const timed = line.words.length > 0 ? alignWords(tokens, line.words, line.start) : []
    const start = timed.length > 0 ? timed[0]!.at : line.start
    const span = timed.length > 0
      ? timed.at(-1)!.until - start
      // What the words need at this line's pace, bounded by both ends: never
      // shorter than a legible reveal, never longer than the slot it has. A
      // sheet that timed the line without timing its words still says where the
      // line stops, and that is a tighter bound than the next line's start —
      // the difference between the two is the instrumental gap.
      : (() => {
          const pace = paces[index]!
          const wanted = Math.max(line.weight * pace, line.singable ? minLine : 0)
          const ceiling = line.end !== null && line.end > line.start
            ? Math.min(line.end, until ?? Number.POSITIVE_INFINITY)
            : until
          return ceiling === null ? wanted : Math.min(wanted, Math.max(ceiling - line.start, 0))
        })()

    const end = start + span

    const frame: LyricFrame = {
      index,
      start: line.start,
      end,
      until: until ?? end,
      hold: 0,
      rest: false,
      dotsAt: 0,
      kind: line.singable ? 'line' : 'interlude',
      text: line.text,
      translation: line.translation,
      script: line.script,
      tokens: timed.length > 0 ? timed : reveal(tokens, line.start, span),
    }
    frame.hold = Math.max(0, frame.until - frame.end)
    frame.rest = frame.hold >= restAt
    // Only a real break clears the line. A two second pause is a held note or a
    // breath, and the finished line should stay lit through it — Apple Music
    // shows its pulsing indicator in instrumental sections, not after every
    // phrase. A short pause therefore keeps the line until the next one starts,
    // and the renderer has nothing to branch on.
    //
    // An interlude is the indicator state by definition: there is no line to
    // hold, so it starts as dots rather than displaying a blank line first.
    frame.dotsAt = !line.singable
      ? frame.start
      : frame.rest
        ? frame.end + lingering
        : frame.until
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
    stateAt(time: number): LyricPlayhead {
      const index = frameIndexAt(time)
      if (index < 0)
        return idle()
      const frame = frames[index]!

      // The last token to have *started* revealing. `progress` then describes
      // how far through that token we are, which is what a continuous fill
      // needs: a stepped renderer would only ask "finished yet?", but Apple
      // Music's gradient sweeps the word it is currently on.
      let token = -1
      let progress = 0
      for (let cursor = frame.tokens.length - 1; cursor >= 0; cursor -= 1) {
        if (frame.tokens[cursor]!.at <= time) {
          token = cursor
          break
        }
      }
      if (token >= 0) {
        const current = frame.tokens[token]!
        const width = Math.max(current.until - current.at, 1e-6)
        progress = clamp((time - current.at) / width, 0, 1)
      }

      // Weighted fill, so a long word is worth more of the line than a short
      // one — the same weighting the reveal itself uses. Each token contributes
      // its own local progress, which is why the line fills smoothly rather than
      // one whole glyph at a time.
      let total = 0
      let filled = 0
      for (const item of frame.tokens) {
        total += item.weight
        const width = Math.max(item.until - item.at, 1e-6)
        filled += item.weight * clamp((time - item.at) / width, 0, 1)
      }
      const fill = total > 0 ? clamp(filled / total, 0, 1) : 0

      // One decision, three looks. `dotsAt` is where the finished line clears
      // and the indicator takes over; before that the line is still the subject.
      const phase: LyricPhase = time < frame.end
        ? 'revealing'
        : time < frame.dotsAt
          ? 'holding'
          : 'dots'

      return {
        frame,
        token,
        revealing: phase === 'revealing',
        holding: phase === 'holding',
        phase,
        // A finished line is fully drawn; a line with nothing to sing has no
        // progress to report at all.
        progress: frame.tokens.length === 0
          ? 0
          : phase === 'revealing' ? progress : 1,
        fill,
      }
    },
  }
}

/** The playhead before the first line, or on a track with no words at all. */
function idle(): LyricPlayhead {
  return {
    frame: null,
    token: -1,
    revealing: false,
    holding: false,
    // No line is on screen, so the view is in its indicator state by
    // definition — this is what an intro renders, and what an outro falls into
    // after the last line clears.
    phase: 'dots',
    progress: 0,
    fill: 0,
  }
}
