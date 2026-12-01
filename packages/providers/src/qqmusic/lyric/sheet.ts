/**
 * Reading QQ Music's lyric payload.
 *
 * QQ serves two formats from one endpoint and does not say which it sent: with
 * `crypt: 1` and `qrc: 1` it answers the word-timed body, but a track with no
 * word level falls back to LRC inside the same encrypted envelope, and a handful
 * of catalogue entries ship neither. Which format arrived is decided by *content*
 * — the shared `readSheet` pipeline ranks readers by what they can describe — so
 * this module only owns what is genuinely QQ's: opening the cipher, and saying
 * which readers exist.
 */

import {
  lrcReader,
  lineSpanReader,
  readSheet,
  usableLines,
  type LyricLine,
  type LyricSheet,
  type SheetReader,
} from '../../music/lyric'
import { decodeEncryptedSheet } from './cipher'

/**
 * The readers QQ bodies are tried against, in the order ties are broken.
 *
 * The word-timed family first: a body that carries per-line spans beats a plain
 * LRC even when it has no words, and the pipeline scores that per body rather
 * than per format. A provider with another format pushes its reader in here.
 */
const READERS: readonly SheetReader[] = [lineSpanReader, lrcReader]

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

/**
 * Builds the sheet from whichever bodies came back.
 *
 * Both the original and the translation are decrypted first, then handed to the
 * shared reader — the translation is a body in the same format, so it goes
 * through the same readers and pairs on line starts, which is the only timestamp
 * the two tracks share.
 */
export async function readLyric(songId: string, payload: LyricPayload): Promise<LyricSheet> {
  const body = await open(payload.lyric, payload.encrypted)
  if (!body) {
    return { provider: 'qqmusic', songId, format: 'none', wordTimed: false, lines: [] }
  }
  const translation = await open(payload.translation, payload.encrypted)

  const read = readSheet(body, { readers: READERS, translation })
  const lines: LyricLine[] = usableLines(read.lines)
  return {
    provider: 'qqmusic',
    songId,
    format: read.format,
    wordTimed: lines.some(line => (line.words?.length ?? 0) > 0),
    lines,
  }
}
