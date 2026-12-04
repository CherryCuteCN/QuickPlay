/**
 * QQ Music's lyric module.
 *
 * The format readers and the ranking pipeline live in the neutral
 * `../../lyric` layer, so another platform can reuse them; what stays here is
 * QQ's own cipher and the choice of which readers its bodies are tried against.
 */

export { decodeEncryptedSheet } from './cipher'
export { readLyric } from './sheet'
export type { LyricPayload } from './sheet'
