/**
 * The line-and-word sheet: `[start,duration]text(start,duration)…`.
 *
 * This is the format QQ serves for tracks whose words it timed, and the same
 * shape appears in KRC and several other platforms' exports. It says the most
 * any sheet can: where the line starts and stops, and where every word inside it
 * starts and stops.
 *
 * Two things make it worth a reader of its own rather than a regex on top of the
 * view. It arrives wrapped in an XML envelope whose payload is one escaped
 * attribute, and it writes a word's *text before* the timing token that
 * describes it — so a left-to-right parse that reads tags first loses a word on
 * every line, and one that splits on whitespace loses the spaces the sheet
 * deliberately attaches to the end of a word.
 */

import type { LyricWord, SheetLine } from '../model'
import { READER_RANK, type SheetReader } from '../read'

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
 * The lyric body, whether or not it arrived wrapped in an XML envelope.
 *
 * The body lives inside an attribute, so a bare body — a cached or hand-written
 * sheet — is passed through untouched. Handing the raw document to the line
 * parser would leave the whole song on one line.
 */
export function unwrapBody(source: string): string {
  const match = LYRIC_CONTENT.exec(source)
  // The attribute value holds real newlines, which XML would normally fold.
  return decodeEntities(match ? match[1]! : source)
}

/**
 * Reads one body into timed lines.
 *
 * Header tags and blanks are dropped, and a line's text is rebuilt from its words
 * rather than from the raw token stream: the sheet splits words in ways a reader
 * would not ("Is " + "it "), and joining the pieces is exactly what the display
 * wants. A line with no words at all — an interlude marker, a credits row with no
 * timing — is kept as text with an empty word list, because the sheet still asked
 * for it to be shown.
 */
export function parseSheetBody(source: string): SheetLine[] {
  const body = unwrapBody(source)
  const lines: SheetLine[] = []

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

    const words: LyricWord[] = []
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

/**
 * The line-and-word reader.
 *
 * Anything it cannot find a `[start,duration]` header in yields nothing, so the
 * pipeline falls through to the LRC reader for a plain body. That is what makes
 * one endpoint that serves either format work without the caller inspecting it.
 */
export const lineSpanReader: SheetReader = {
  format: 'qrc',
  rank: READER_RANK.word,
  read: parseSheetBody,
}
