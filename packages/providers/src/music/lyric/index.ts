/**
 * Public surface of the lyric layer.
 *
 * Lyrics are a catalog capability, not a package of their own: they sit under
 * `music/` beside quality, membership, and the highlight detector, because they
 * are one more thing a `MusicSource` answers about a track. Only the *formats*
 * differ per platform — the sheet a view draws is neutral, and this directory is
 * where that distinction lives.
 *
 * Three parts, each usable on its own:
 *
 * - `model` — the neutral sheet a view draws, and the one shape every provider
 *   answers with.
 * - `formats` — readers for the bodies platforms serve (LRC, and the
 *   `[start,duration]` word-timed family). Each is a `SheetReader`, so a new
 *   platform is one reader pushed into the list.
 * - `read` — the pipeline that picks the best reader for a body and joins the
 *   translation and pronunciation tracks onto it.
 *
 * A provider adds lyrics by exporting a reader and letting `readSheet` rank it.
 * It does not need to know how a sheet is drawn, and the view does not need to
 * know which platform it came from.
 */

export { emptyLyricSheet, hasWordTimings } from './model'
export type { LyricLine, LyricSheet, LyricWord, SheetLine } from './model'

export { pairTranslations, usableGloss } from './gloss'
export type { GlossLine } from './gloss'

export { isWordTimed, READER_RANK, readSheet, usableLines } from './read'
export type { ReadOptions, ReadResult, SheetReader } from './read'

export { lrcReader, parseLrc } from './formats/lrc'
export type { TimedText } from './formats/lrc'
export { lineSpanReader, parseSheetBody, unwrapBody } from './formats/span'
