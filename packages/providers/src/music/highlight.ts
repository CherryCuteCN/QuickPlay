/**
 * The hook point of a song — where its chorus starts — one vocabulary for every
 * provider.
 *
 * A progress bar wants to mark "the part worth jumping to" without knowing
 * anything about a platform's internals, and every platform answers that
 * question differently. QQ ships a platform-picked excerpt, a streaming service
 * may ship a curated highlight, and a service that ships neither still has timed
 * lyrics that repeat the chorus verbatim.
 *
 * The contract is deliberately a *single point*: a second count from the top of
 * the track, plus which source said so. An end bound would be a platform detail
 * leaking upward — the providers that can only derive a point would report
 * `null` there, so every caller would carry a field that is usually empty. When
 * something actually needs to play the run (not just mark it), it can ask for
 * one then.
 */

/** Where a hook point came from, so a UI can be honest about its accuracy. */
export type HighlightSource =
  /** The platform declared the position itself; treat it as authoritative. */
  | 'platform'
  /** Derived from the lyric track by {@link chorusFromLyrics}; best effort. */
  | 'lyric'

/**
 * Where the chorus starts.
 *
 * `at` is a position in the track in seconds, from the same zero the player's
 * own clock uses — that is what makes it drawable on a seek bar and clickable to
 * seek. It is a marker, not a clip.
 */
export interface HighlightPoint {
  /** Chorus start, in seconds from the top of the track. */
  at: number
  /** Which source produced this position. */
  source: HighlightSource
}

/** One timed lyric line, the only input the fallback detector needs. */
export interface TimedTextLine {
  /** Start time in seconds. */
  time: number
  text: string
}

export interface ChorusOptions {
  /**
   * Seconds of track that cannot hold the chorus.
   *
   * Choruses sit after an intro, so a repeated line inside the first verse (or a
   * credits block that repeats a name) is not a hook. Twenty seconds is below
   * almost every intro and still well before the first chorus.
   */
  minStart?: number
  /**
   * How many consecutive lines must recur before the run counts as a chorus.
   *
   * Two is the floor: a chorus is by definition sung more than once, and a
   * single repeated line is usually a hook phrase inside a verse.
   */
  minRepeats?: number
}

/**
 * Lyric lines that describe the song rather than sing it.
 *
 * Every provider's lyric track opens with a credits block (`作词：…`,
 * `Composer: …`), and those labels repeat often enough to fool a naive
 * repeat-detector into calling the credits the chorus.
 */
const CREDIT_LINE = /^(?:作词|作曲|编曲|制作人?|词|曲|混音|录音|录音师|吉他|贝斯|鼓|和声|合声|合音|演唱|监制|出品人?|发行|母带|统筹|弦乐|钢琴|策划|OP|SP|Producer|Composer|Lyricist|Arranger|Mixing|Mastering)\s*[:：]/i

/** A lyric line with a usable start time and something actually sung. */
function singable(line: TimedTextLine): boolean {
  const text = line.text.trim()
  if (text.length === 0)
    return false
  if (CREDIT_LINE.test(text))
    return false
  return Number.isFinite(line.time) && line.time >= 0
}

/**
 * Derives the chorus start from timed lyrics, when the platform declares none.
 *
 * The signal is structural repetition, because that is what a chorus *is*: a run
 * of consecutive lines that comes back verbatim. Two things matter, and both are
 * what a naive detector gets wrong:
 *
 * - **How many times a run returns, not how long it is.** A verse is usually
 *   longer than a chorus but returns fewer times, so scoring by length picks the
 *   verse almost every time. `刮风这天…` returns three times while the nine-line
 *   verse before it returns once.
 * - **The answer is the run's *first* occurrence.** The later copies are what
 *   proved the repetition, but a marker belongs at the first chorus.
 *
 * Ties go to the longer run, then to the later one: in verse–chorus form the
 * chorus follows the verse, so among equally repeated blocks the later is the
 * chorus.
 *
 * Returns null when nothing repeats (a through-composed song) or when every
 * repeat sits inside the intro — the honest answer, since guessing would put a
 * marker at a random line.
 */
export function chorusFromLyrics(
  lines: readonly TimedTextLine[],
  options: ChorusOptions = {},
): HighlightPoint | null {
  const minStart = options.minStart ?? 20
  const minRepeats = options.minRepeats ?? 2

  const sung = lines.filter(singable).slice().sort((left, right) => left.time - right.time)
  if (sung.length < minRepeats)
    return null

  const text = sung.map(line => line.text.trim())

  /** Length of the longest run at `index` that recurs later without overlapping. */
  function runLength(index: number): number {
    let best = 0
    for (let later = index + 1; later < text.length; later += 1) {
      const limit = Math.min(text.length - later, later - index)
      let run = 0
      while (run < limit && text[index + run] === text[later + run])
        run += 1
      if (run > best)
        best = run
    }
    return best
  }

  /** How many times this exact run occurs in the track, the original included. */
  function occurrences(index: number, length: number): number {
    let count = 0
    for (let start = 0; start + length <= text.length; start += 1) {
      let run = 0
      while (run < length && text[start + run] === text[index + run])
        run += 1
      if (run === length)
        count += 1
    }
    return count
  }

  /** First index this run occurs at, which is where a marker belongs. */
  function firstOccurrence(index: number, length: number): number {
    for (let start = 0; start <= index; start += 1) {
      let run = 0
      while (run < length && text[start + run] === text[index + run])
        run += 1
      if (run === length)
        return start
    }
    return index
  }

  let anchor = -1
  let anchorLength = 0
  let anchorCount = 0
  for (let index = 0; index < sung.length; index += 1) {
    if (sung[index]!.time < minStart)
      continue
    const length = runLength(index)
    if (length < minRepeats)
      continue
    const opening = firstOccurrence(index, length)
    // A block whose opening sits in the intro is an intro vamp, not the chorus.
    if (sung[opening]!.time < minStart)
      continue
    const count = occurrences(index, length)
    const better = count > anchorCount
      || (count === anchorCount && length > anchorLength)
      || (count === anchorCount && length === anchorLength && opening > anchor)
    if (better) {
      anchor = opening
      anchorLength = length
      anchorCount = count
    }
  }
  if (anchor < 0)
    return null

  return { at: sung[anchor]!.time, source: 'lyric' }
}
