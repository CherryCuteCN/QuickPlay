/**
 * Choosing the best lyric sheet a track has.
 *
 * QQ serves two formats from one endpoint and does not say which it sent: with
 * `crypt: 0` it answers LRC (line starts only), with `crypt: 1` and `qrc: 1` it
 * answers the word-timed QRC — but a track with no word level falls back to LRC
 * inside the same encrypted envelope, and a handful of catalogue entries ship
 * neither. The ranking is therefore made from the *content*, not from the flags:
 *
 * 1. **QRC with word timings** — the platform performed the line, so the view
 *    replays that performance instead of estimating it.
 * 2. **QRC with line timings only** — still better than LRC, because each line
 *    carries its own duration instead of leaving the view to infer one.
 * 3. **LRC** — the plain body, which is what an instrumental stub and most
 *    catalogue entries answer with.
 *
 * Getting this order right is the whole point of the module. The previous
 * implementation asked for LRC only, so every track with word timings was drawn
 * from line starts alone — the view then guessed a rhythm for a line whose real
 * rhythm the platform had already shipped.
 */

import type { QQMusicLyric, QQMusicLyricLine } from '../types'
import { decodeEncryptedSheet } from './cipher'
import { linesFromLrc, pairTranslations, translationLines, usableTranslation } from './lrc'
import { parseQrc } from './qrc'

/** What one lyric endpoint call returned, still encrypted. */
export interface LyricPayload {
  /** Hex cipher, or a plain body when the request asked for no encryption. */
  lyric: string | null
  translation: string | null
  /** True when the bodies are hex rather than readable text. */
  encrypted: boolean
}

/** True when a body looks like a hex cipher rather than a lyric sheet. */
function looksEncrypted(body: string): boolean {
  if (body.length < 16 || body.length % 2 !== 0)
    return false
  return /^[0-9a-f]+$/i.test(body)
}

/** Opens one body, decrypting when it arrived as cipher. */
async function open(body: string | null, encrypted: boolean): Promise<string | null> {
  if (!body) return null
  if (!encrypted || !looksEncrypted(body))
    return body
  return decodeEncryptedSheet(body)
}

const EMPTY: QQMusicLyric = {
  lyricBase64: null,
  translationBase64: null,
  lyric: null,
  translation: null,
  wordTimed: false,
  lines: [],
}

/**
 * Builds the sheet from whichever bodies came back.
 *
 * Both formats can carry a translation, and both are paired the same way — the
 * word-timed body pairs through its line starts, which is the only timestamp the
 * two tracks share.
 */
export async function readLyric(payload: LyricPayload): Promise<QQMusicLyric> {
  const body = await open(payload.lyric, payload.encrypted)
  if (!body)
    return EMPTY
  const translation = await open(payload.translation, payload.encrypted)

  const qrc = parseQrc(body)
  if (qrc.length > 0) {
    // A QRC sheet is worth keeping even when it has no word timings: each line
    // carries its own duration, which LRC never says. Only a body that is not
    // QRC at all falls through to the LRC reader below.
    const wordTimed = qrc.some(line => line.words.length > 0)
    const glosses = pairTranslations(qrc, translationLines(translation), line => line.start)
    const lines: QQMusicLyricLine[] = qrc.map((line, index) => ({
      time: line.start,
      text: line.text,
      translation: glosses[index] ?? null,
      end: line.end,
      words: line.words,
    }))
    return {
      lyricBase64: null,
      translationBase64: null,
      lyric: body,
      translation,
      wordTimed,
      lines: usable(lines),
    }
  }

  const lines = linesFromLrc(body, translation)
  return {
    lyricBase64: null,
    translationBase64: null,
    lyric: body,
    translation,
    wordTimed: false,
    lines: usable(lines),
  }
}

/**
 * Drops what the view has nothing to draw for: a line with neither words nor a
 * gloss is a marker the platform printed for itself, and a line timed before the
 * track starts cannot be placed at all.
 */
function usable(lines: readonly QQMusicLyricLine[]): QQMusicLyricLine[] {
  return lines.filter((line) => {
    if (!Number.isFinite(line.time) || line.time < 0)
      return false
    return line.text.length > 0 || usableTranslation(line.translation ?? '') !== null
  })
}
