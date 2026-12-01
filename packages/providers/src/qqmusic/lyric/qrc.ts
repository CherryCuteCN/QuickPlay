/**
 * Reading QQ Music's word-timed lyric sheet.
 *
 * LRC says when a line starts. QRC says when every word inside it does, which
 * is the difference between a lyric view that guesses a line's rhythm from its
 * text and one that shows the rhythm the singer actually used. The format is an
 * XML envelope whose only payload is one escaped attribute:
 *
 * ```text
 * [ti:晴天]
 * [offset:0]
 * [0,2250]晴(0,160)天(160,160) (320,160)-(480,160) (640,160)周(800,160)…
 * ```
 *
 * Each line opens with `[start,duration]` in milliseconds, and each word is
 * *followed* by its own `(start,duration)` — the text precedes the timing that
 * describes it, which is the one thing a naive left-to-right parse gets wrong.
 * A word's span is its own duration, not the space up to the next token: the
 * sheet is telling us the singer paused, and that pause is the animation.
 *
 * This module only reads. Ranking the sources — QRC when a track has it, LRC
 * when it does not — is the caller's job, since only the caller knows what else
 * it fetched.
 */

/** One timed word, in seconds from the top of the track. */
export interface QrcWord {
  text: string
  /** When the word begins to be sung. */
  start: number
  /** When it stops. Equal to `start` when the sheet gives no duration. */
  end: number
}

/** One line of a timed sheet, with the words inside it in order. */
export interface QrcLine {
  start: number
  /** Line end from the sheet itself, or the last word's end when it has none. */
  end: number
  text: string
  words: QrcWord[]
}

/** `[ti:…]`, `[ar:…]`, `[offset:…]` and the rest of the header block. */
const HEADER_TAG = /^\[[a-z]+:/i

/** A line header: `[startMs,durationMs]`. */
const LINE_HEADER = /^\[(\d+),(\d+)\]([\s\S]*)$/

/**
 * A word's timing marker: `(start,duration)`.
 *
 * Some sheets carry a third field. It is ignored, not rejected — the two that
 * matter come first, and dropping a whole line over a field we do not use would
 * lose the words entirely.
 */
const WORD_MARKER = /\((\d+),(\d+)(?:,\d+)?\)/g

/** The payload attribute of the `<Lyric_1 …/>` element. */
const LYRIC_CONTENT = /LyricContent\s*=\s*"([\s\S]*?)"\s*\/?>/

/** The named entities a lyric body actually contains. */
const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
  nbsp: ' ',
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X'
        ? Number.parseInt(name.slice(2), 16)
        : Number.parseInt(name.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10_FFFF
        ? String.fromCodePoint(code)
        : whole
    }
    return ENTITIES[name.toLowerCase()] ?? whole
  })
}

/**
 * The lyric body, whether or not it arrived wrapped in XML.
 *
 * The request asks for `crypt: 0` and gets LRC back, but the word-timed variant
 * is always delivered as XML with the body inside an attribute. Handing the raw
 * document to the line parser would leave the whole song on one line, so the
 * attribute is unwrapped first — and a body that is already bare is passed
 * through untouched, which keeps this usable for a cached or hand-written sheet.
 */
export function unwrapQrc(source: string): string {
  const match = LYRIC_CONTENT.exec(source)
  // The attribute value holds real newlines, which XML would normally fold.
  return decodeEntities(match ? match[1]! : source)
}

/**
 * Reads one lyric body into timed lines.
 *
 * Header tags and blanks are dropped, and the remaining text of a line is
 * rebuilt from its words rather than from the raw token stream: the sheet
 * splits words in ways a reader would not ("Is " + "it "), and joining the
 * pieces is exactly what the display wants. A line with no words at all — an
 * interlude marker, a credits row with no timing — is kept as text with an
 * empty `words` list, because the sheet still asked for it to be shown.
 */
export function parseQrc(source: string): QrcLine[] {
  const body = unwrapQrc(source)
  const lines: QrcLine[] = []

  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trimEnd()
    if (line.length === 0 || HEADER_TAG.test(line))
      continue

    const header = LINE_HEADER.exec(line)
    if (!header)
      continue

    const start = Number(header[1]) / 1000
    const duration = Number(header[2]) / 1000
    const payload = header[3]!

    const words: QrcWord[] = []
    const text: string[] = []
    let cursor = 0
    WORD_MARKER.lastIndex = 0
    for (const marker of payload.matchAll(WORD_MARKER)) {
      const index = marker.index ?? 0
      const piece = payload.slice(cursor, index)
      cursor = index + marker[0].length
      // The text before a marker is that marker's word, spaces included: the
      // sheet keeps a trailing space as part of the word it follows, so
      // rebuilding a line from the pieces restores the original spacing.
      if (piece.length > 0) {
        const wordStart = Number(marker[1]) / 1000
        const wordEnd = wordStart + Number(marker[2]) / 1000
        words.push({ text: piece, start: wordStart, end: Math.max(wordStart, wordEnd) })
        text.push(piece)
      }
    }
    // Anything after the last marker has no timing of its own; it still belongs
    // to the line, so it is kept as text and left out of the word list.
    const trailing = payload.slice(cursor)
    if (trailing.length > 0)
      text.push(trailing)

    const last = words.at(-1)
    const end = last ? Math.max(start + duration, last.end) : start + duration
    lines.push({ start, end, text: text.join('').trim(), words })
  }

  lines.sort((left, right) => left.start - right.start)
  return lines
}
