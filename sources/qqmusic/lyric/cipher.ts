/**
 * The cipher behind QQ Music's word-timed lyric sheets.
 *
 * `GetPlayLyricInfo` with `crypt: 1` answers with a hex string. It is not a
 * lyric: it is a zlib stream that a Tencent-flavoured 3DES has turned into
 * noise, and the plaintext only appears after the right key, the right bit
 * order, and an inflate.
 *
 * Two details keep this from being a stock `des-ede3` call, and both were
 * confirmed against live payloads rather than assumed:
 *
 * - **The cipher is not standard DES.** QQ ships a derivative whose bit
 *   numbering reverses the byte order inside each 32-bit half-block, and whose
 *   second and fourth S-boxes hold two values a stock DES would not. A platform
 *   DES (or WebCrypto) decrypts this to garbage, so the permutation tables and
 *   S-boxes are carried here verbatim.
 * - **The compressed stream is padded.** The payload is padded with NUL bytes to
 *   a whole number of 8-byte cipher blocks, so the plaintext always ends in up
 *   to seven zero bytes. `DecompressionStream` rejects those as trailing junk,
 *   which is why {@link inflate} trims before it decompresses.
 *
 * Nothing here reaches for a Node builtin: `DecompressionStream` and `Blob` are
 * present in both Electron's main process and the tests, so the provider stays
 * one implementation for every host.
 */

/** The 24-byte key QQ uses for every QRC payload. Public since 2013. */
const KEY = new Uint8Array([
  0x21, 0x40, 0x23, 0x29, 0x28, 0x2A, 0x24, 0x25, 0x31, 0x32, 0x33, 0x5A, 0x58, 0x43, 0x21, 0x40,
  0x21, 0x40, 0x23, 0x29, 0x28, 0x4E, 0x48, 0x4C,
])

/** A cipher block, in bytes. */
const BLOCK = 8

const ENCRYPT = 1
const DECRYPT = 0

/* eslint-disable @typescript-eslint/naming-convention */
const SBOX1 = [14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7, 0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8, 4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0, 15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13]
const SBOX2 = [15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10, 3, 13, 4, 7, 15, 2, 8, 15, 12, 0, 1, 10, 6, 9, 11, 5, 0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15, 13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9]
const SBOX3 = [10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8, 13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1, 13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7, 1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12]
const SBOX4 = [7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15, 13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9, 10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4, 3, 15, 0, 6, 10, 10, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14]
const SBOX5 = [2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9, 14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6, 4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14, 11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3]
const SBOX6 = [12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11, 10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8, 9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6, 4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13]
const SBOX7 = [4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1, 13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6, 1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2, 6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12]
const SBOX8 = [13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7, 1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2, 7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8, 2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11]
/* eslint-enable @typescript-eslint/naming-convention */

const KEY_ROUND_SHIFT = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1]
const KEY_PERMUTATION_C = [56, 48, 40, 32, 24, 16, 8, 0, 57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35]
const KEY_PERMUTATION_D = [62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 60, 52, 44, 36, 28, 20, 12, 4, 27, 19, 11, 3]
const KEY_COMPRESSION = [13, 16, 10, 23, 0, 4, 2, 27, 14, 5, 20, 9, 22, 18, 11, 3, 25, 7, 15, 6, 26, 19, 12, 1, 40, 51, 30, 36, 46, 54, 29, 39, 50, 44, 32, 47, 43, 48, 38, 55, 33, 52, 45, 41, 49, 35, 28, 31]

/** The sixteen 6-byte round keys of one DES key. */
type Schedule = Uint8Array[]

/** The three keys of a 3DES-EDE decrypt, already in application order. */
type Schedules = [Schedule, Schedule, Schedule]

/**
 * One bit of a block, placed at bit `target` of the result.
 *
 * The byte index is the odd part: a bit number counts down from the most
 * significant bit of the *last* byte of each half-block, which is what makes
 * this QQ's DES rather than the standard one.
 */
function bitnum(source: Uint8Array, bit: number, target: number): number {
  const index = Math.floor(bit / 32) * 4 + 3 - Math.floor((bit % 32) / 8)
  return ((((source[index]! >>> (7 - (bit % 8))) & 0x01) << target) >>> 0)
}

/** Copy one bit of a 32-bit word to bit `target` of a byte, most significant first. */
function bitnumIntr(value: number, bit: number, target: number): number {
  return (((value >>> (31 - bit)) & 1) << target) & 0xFF
}

/** Move bit 31 of `value` shifted left by `shift` down to `drop`. */
function bitnumIntl(value: number, shift: number, drop: number): number {
  return ((((value << shift) >>> 0) & 0x8000_0000) >>> drop) >>> 0
}

/** Re-index a 6-bit S-box address into the row/column layout these tables use. */
function sboxBit(value: number): number {
  return ((value & 0x20) | ((value & 0x1F) >>> 1) | ((value & 0x01) << 4)) & 0x3F
}

/** Expand one 8-byte key into its round keys, in the order this direction uses. */
function keySchedule(key: Uint8Array, mode: number): Schedule {
  const schedule: Schedule = Array.from({ length: 16 }, () => new Uint8Array(6))

  let c = 0
  let d = 0
  let target = 31
  for (const permutation of KEY_PERMUTATION_C) {
    c = (c | bitnum(key, permutation, target)) >>> 0
    target -= 1
  }
  target = 31
  for (const permutation of KEY_PERMUTATION_D) {
    d = (d | bitnum(key, permutation, target)) >>> 0
    target -= 1
  }

  for (let index = 0; index < 16; index += 1) {
    const shift = KEY_ROUND_SHIFT[index]!
    c = (((c << shift) >>> 0) | (c >>> (28 - shift))) >>> 0
    c = (c & 0xFFFF_FFF0) >>> 0
    d = (((d << shift) >>> 0) | (d >>> (28 - shift))) >>> 0
    d = (d & 0xFFFF_FFF0) >>> 0

    // Decrypting applies the rounds backwards, so the schedule is written in
    // reverse rather than walked in reverse at crypt time.
    const keys: Uint8Array = schedule[mode === DECRYPT ? 15 - index : index]!
    keys.fill(0)
    for (let bit = 0; bit < 24; bit += 1) {
      keys[Math.floor(bit / 8)]! |= bitnumIntr(c, KEY_COMPRESSION[bit]!, 7 - (bit % 8))
    }
    for (let bit = 24; bit < 48; bit += 1) {
      keys[Math.floor(bit / 8)]! |= bitnumIntr(d, KEY_COMPRESSION[bit]! - 27, 7 - (bit % 8))
    }
  }
  return schedule
}

/** The initial permutation: eight bytes in, two 32-bit halves out. */
function initialPermutation(input: Uint8Array): [number, number] {
  const left = (
    bitnum(input, 57, 31) | bitnum(input, 49, 30) | bitnum(input, 41, 29) | bitnum(input, 33, 28)
    | bitnum(input, 25, 27) | bitnum(input, 17, 26) | bitnum(input, 9, 25) | bitnum(input, 1, 24)
    | bitnum(input, 59, 23) | bitnum(input, 51, 22) | bitnum(input, 43, 21) | bitnum(input, 35, 20)
    | bitnum(input, 27, 19) | bitnum(input, 19, 18) | bitnum(input, 11, 17) | bitnum(input, 3, 16)
    | bitnum(input, 61, 15) | bitnum(input, 53, 14) | bitnum(input, 45, 13) | bitnum(input, 37, 12)
    | bitnum(input, 29, 11) | bitnum(input, 21, 10) | bitnum(input, 13, 9) | bitnum(input, 5, 8)
    | bitnum(input, 63, 7) | bitnum(input, 55, 6) | bitnum(input, 47, 5) | bitnum(input, 39, 4)
    | bitnum(input, 31, 3) | bitnum(input, 23, 2) | bitnum(input, 15, 1) | bitnum(input, 7, 0)
  ) >>> 0

  const right = (
    bitnum(input, 56, 31) | bitnum(input, 48, 30) | bitnum(input, 40, 29) | bitnum(input, 32, 28)
    | bitnum(input, 24, 27) | bitnum(input, 16, 26) | bitnum(input, 8, 25) | bitnum(input, 0, 24)
    | bitnum(input, 58, 23) | bitnum(input, 50, 22) | bitnum(input, 42, 21) | bitnum(input, 34, 20)
    | bitnum(input, 26, 19) | bitnum(input, 18, 18) | bitnum(input, 10, 17) | bitnum(input, 2, 16)
    | bitnum(input, 60, 15) | bitnum(input, 52, 14) | bitnum(input, 44, 13) | bitnum(input, 36, 12)
    | bitnum(input, 28, 11) | bitnum(input, 20, 10) | bitnum(input, 12, 9) | bitnum(input, 4, 8)
    | bitnum(input, 62, 7) | bitnum(input, 54, 6) | bitnum(input, 46, 5) | bitnum(input, 38, 4)
    | bitnum(input, 30, 3) | bitnum(input, 22, 2) | bitnum(input, 14, 1) | bitnum(input, 6, 0)
  ) >>> 0

  return [left, right]
}

/** The inverse of {@link initialPermutation}: two halves back to eight bytes. */
function inversePermutation(state: [number, number], output: Uint8Array): void {
  const [left, right] = state
  output[3] = bitnumIntr(right, 7, 7) | bitnumIntr(left, 7, 6) | bitnumIntr(right, 15, 5) | bitnumIntr(left, 15, 4) | bitnumIntr(right, 23, 3) | bitnumIntr(left, 23, 2) | bitnumIntr(right, 31, 1) | bitnumIntr(left, 31, 0)
  output[2] = bitnumIntr(right, 6, 7) | bitnumIntr(left, 6, 6) | bitnumIntr(right, 14, 5) | bitnumIntr(left, 14, 4) | bitnumIntr(right, 22, 3) | bitnumIntr(left, 22, 2) | bitnumIntr(right, 30, 1) | bitnumIntr(left, 30, 0)
  output[1] = bitnumIntr(right, 5, 7) | bitnumIntr(left, 5, 6) | bitnumIntr(right, 13, 5) | bitnumIntr(left, 13, 4) | bitnumIntr(right, 21, 3) | bitnumIntr(left, 21, 2) | bitnumIntr(right, 29, 1) | bitnumIntr(left, 29, 0)
  output[0] = bitnumIntr(right, 4, 7) | bitnumIntr(left, 4, 6) | bitnumIntr(right, 12, 5) | bitnumIntr(left, 12, 4) | bitnumIntr(right, 20, 3) | bitnumIntr(left, 20, 2) | bitnumIntr(right, 28, 1) | bitnumIntr(left, 28, 0)
  output[7] = bitnumIntr(right, 3, 7) | bitnumIntr(left, 3, 6) | bitnumIntr(right, 11, 5) | bitnumIntr(left, 11, 4) | bitnumIntr(right, 19, 3) | bitnumIntr(left, 19, 2) | bitnumIntr(right, 27, 1) | bitnumIntr(left, 27, 0)
  output[6] = bitnumIntr(right, 2, 7) | bitnumIntr(left, 2, 6) | bitnumIntr(right, 10, 5) | bitnumIntr(left, 10, 4) | bitnumIntr(right, 18, 3) | bitnumIntr(left, 18, 2) | bitnumIntr(right, 26, 1) | bitnumIntr(left, 26, 0)
  output[5] = bitnumIntr(right, 1, 7) | bitnumIntr(left, 1, 6) | bitnumIntr(right, 9, 5) | bitnumIntr(left, 9, 4) | bitnumIntr(right, 17, 3) | bitnumIntr(left, 17, 2) | bitnumIntr(right, 25, 1) | bitnumIntr(left, 25, 0)
  output[4] = bitnumIntr(right, 0, 7) | bitnumIntr(left, 0, 6) | bitnumIntr(right, 8, 5) | bitnumIntr(left, 8, 4) | bitnumIntr(right, 16, 3) | bitnumIntr(left, 16, 2) | bitnumIntr(right, 24, 1) | bitnumIntr(left, 24, 0)
}

/** The Feistel function: expand, mix with the round key, and pass through the S-boxes. */
function feistel(state: number, key: Uint8Array): number {
  const mixed = new Uint8Array(6)

  const first = (
    bitnumIntl(state, 31, 0) | ((state & 0xF000_0000) >>> 1)
    | bitnumIntl(state, 4, 5) | bitnumIntl(state, 3, 6)
    | ((state & 0x0F00_0000) >>> 3)
    | bitnumIntl(state, 8, 11) | bitnumIntl(state, 7, 12)
    | ((state & 0x00F0_0000) >>> 5)
    | bitnumIntl(state, 12, 17) | bitnumIntl(state, 11, 18)
    | ((state & 0x000F_0000) >>> 7)
    | bitnumIntl(state, 16, 23)
  ) >>> 0

  const second = (
    bitnumIntl(state, 15, 0) | (((state & 0x0000_F000) << 15) >>> 0)
    | bitnumIntl(state, 20, 5) | bitnumIntl(state, 19, 6)
    | (((state & 0x0000_0F00) << 13) >>> 0)
    | bitnumIntl(state, 24, 11) | bitnumIntl(state, 23, 12)
    | (((state & 0x0000_00F0) << 11) >>> 0)
    | bitnumIntl(state, 28, 17) | bitnumIntl(state, 27, 18)
    | (((state & 0x0000_000F) << 9) >>> 0)
    | bitnumIntl(state, 0, 23)
  ) >>> 0

  mixed[0] = (first >>> 24) & 0xFF
  mixed[1] = (first >>> 16) & 0xFF
  mixed[2] = (first >>> 8) & 0xFF
  mixed[3] = (second >>> 24) & 0xFF
  mixed[4] = (second >>> 16) & 0xFF
  mixed[5] = (second >>> 8) & 0xFF

  for (let index = 0; index < 6; index += 1)
    mixed[index]! ^= key[index]!

  const sboxed = (
    ((SBOX1[sboxBit(mixed[0]! >>> 2)]! << 28) >>> 0)
    | ((SBOX2[sboxBit(((mixed[0]! & 0x03) << 4) | (mixed[1]! >>> 4))]! << 24) >>> 0)
    | ((SBOX3[sboxBit(((mixed[1]! & 0x0F) << 2) | (mixed[2]! >>> 6))]! << 20) >>> 0)
    | ((SBOX4[sboxBit(mixed[2]! & 0x3F)]! << 16) >>> 0)
    | ((SBOX5[sboxBit(mixed[3]! >>> 2)]! << 12) >>> 0)
    | ((SBOX6[sboxBit(((mixed[3]! & 0x03) << 4) | (mixed[4]! >>> 4))]! << 8) >>> 0)
    | ((SBOX7[sboxBit(((mixed[4]! & 0x0F) << 2) | (mixed[5]! >>> 6))]! << 4) >>> 0)
    | SBOX8[sboxBit(mixed[5]! & 0x3F)]!
  ) >>> 0

  return (
    bitnumIntl(sboxed, 15, 0) | bitnumIntl(sboxed, 6, 1)
    | bitnumIntl(sboxed, 19, 2) | bitnumIntl(sboxed, 20, 3)
    | bitnumIntl(sboxed, 28, 4) | bitnumIntl(sboxed, 11, 5)
    | bitnumIntl(sboxed, 27, 6) | bitnumIntl(sboxed, 16, 7)
    | bitnumIntl(sboxed, 0, 8) | bitnumIntl(sboxed, 14, 9)
    | bitnumIntl(sboxed, 22, 10) | bitnumIntl(sboxed, 25, 11)
    | bitnumIntl(sboxed, 4, 12) | bitnumIntl(sboxed, 17, 13)
    | bitnumIntl(sboxed, 30, 14) | bitnumIntl(sboxed, 9, 15)
    | bitnumIntl(sboxed, 1, 16) | bitnumIntl(sboxed, 7, 17)
    | bitnumIntl(sboxed, 23, 18) | bitnumIntl(sboxed, 13, 19)
    | bitnumIntl(sboxed, 31, 20) | bitnumIntl(sboxed, 26, 21)
    | bitnumIntl(sboxed, 2, 22) | bitnumIntl(sboxed, 8, 23)
    | bitnumIntl(sboxed, 18, 24) | bitnumIntl(sboxed, 12, 25)
    | bitnumIntl(sboxed, 29, 26) | bitnumIntl(sboxed, 5, 27)
    | bitnumIntl(sboxed, 21, 28) | bitnumIntl(sboxed, 10, 29)
    | bitnumIntl(sboxed, 3, 30) | bitnumIntl(sboxed, 24, 31)
  ) >>> 0
}

/** One DES block. The schedule's round order decides the direction. */
function cryptBlock(input: Uint8Array, output: Uint8Array, schedule: Schedule): void {
  const state = initialPermutation(input)
  for (let round = 0; round < 15; round += 1) {
    const previous = state[1]
    state[1] = (feistel(state[1], schedule[round]!) ^ state[0]) >>> 0
    state[0] = previous
  }
  state[0] = (feistel(state[1], schedule[15]!) ^ state[0]) >>> 0
  inversePermutation(state, output)
}

/**
 * The three schedules of a 3DES-EDE decrypt.
 *
 * EDE decrypts as D(K3) → E(K2) → D(K1), so the key halves are laid out in
 * reverse application order and only the middle one runs forward.
 */
function decryptSchedules(key: Uint8Array): Schedules {
  return [
    keySchedule(key.subarray(16, 24), DECRYPT),
    keySchedule(key.subarray(8, 16), ENCRYPT),
    keySchedule(key.subarray(0, 8), DECRYPT),
  ]
}

/** Parse a hex payload into bytes. Null when it is not a whole number of blocks. */
function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.replace(/\s+/g, '')
  if (clean.length === 0 || clean.length % 2 !== 0 || clean.length / 2 % BLOCK !== 0)
    return null
  const bytes = new Uint8Array(clean.length / 2)
  for (let index = 0; index < bytes.length; index += 1) {
    const value = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16)
    if (!Number.isFinite(value))
      return null
    bytes[index] = value
  }
  return bytes
}

/** Undo the QQ 3DES. The result is still a compressed stream. */
function decrypt(hex: string): Uint8Array | null {
  const cipher = hexToBytes(hex)
  if (!cipher)
    return null
  const schedules = decryptSchedules(KEY)
  const plain = new Uint8Array(cipher.length)
  const stages = [new Uint8Array(BLOCK), new Uint8Array(BLOCK), new Uint8Array(BLOCK)]
  for (let offset = 0; offset < cipher.length; offset += BLOCK) {
    let block = cipher.subarray(offset, offset + BLOCK)
    for (let stage = 0; stage < 3; stage += 1) {
      cryptBlock(block, stages[stage]!, schedules[stage]!)
      block = stages[stage]!
    }
    plain.set(stages[2]!, offset)
  }
  return plain
}

/** Inflate a zlib stream that may be followed by the cipher's block padding. */
async function inflate(bytes: Uint8Array): Promise<string | null> {
  // The NUL padding is visible in the plaintext, so it is removed before the
  // first attempt rather than after a failure.
  let end = bytes.length
  while (end > 0 && bytes[end - 1] === 0) end -= 1

  for (let trim = 0; trim < BLOCK && end - trim > 0; trim += 1) {
    // A copy, not a view: `Blob` needs a buffer it can own, and a subarray of a
    // larger one is a `SharedArrayBuffer` candidate as far as the type goes.
    const chunk = new Uint8Array(end - trim)
    chunk.set(bytes.subarray(0, end - trim))
    try {
      const stream = new Blob([chunk]).stream()
      return await new Response(stream.pipeThrough(new DecompressionStream('deflate'))).text()
    }
    catch {
      // A short read is the only expected failure here: the trim simply landed
      // mid-stream. One more byte off and the next attempt starts clean.
    }
  }
  return null
}

/**
 * Open one encrypted lyric payload, from the hex on the wire to its text.
 *
 * Null is the honest answer for anything this cannot open — a truncated body, a
 * payload already in the clear, a stream that is not zlib — so the caller can
 * fall back to the plain request instead of surfacing half a song.
 */
export async function decodeEncryptedSheet(hex: string): Promise<string | null> {
  const plain = decrypt(hex)
  return plain ? inflate(plain) : null
}
