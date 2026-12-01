/**
 * Opening QQ's encrypted lyric payload.
 *
 * Every fixture here is real cipher output: a zlib stream, padded to a whole
 * number of 8-byte blocks and run through Tencent's 3DES. What matters is that
 * this file can open it without a platform DES — the shipped cipher is not
 * standard, and a `des-ede3` call would silently produce garbage rather than
 * fail, which is why the round trip is asserted against readable text.
 */

import { describe, expect, it } from 'vitest'
import { decodeEncryptedSheet } from '../../../packages/providers/src/qqmusic/lyric/cipher'

/** A word-timed sheet, encrypted exactly as the endpoint serves it. */
const WORD_TIMED =
  '9ECA3CEF557D193F959BD8B5BC19AB1AE45B44AD446278D08E5464B3193FA3DA7DFD6DCDDD9E24C01F96CE742CDE709401A8EA812F68CBA79295C076D89373342753AEAFD3FA141180176CD28F930F03480DB746365016FA274086675007E5D2EAE920D8465500F018DF14DA5DAB48E5F5D3E937788B4ABCDA668102D1C1F3C1FAE90F1BBAAB3E0A490A7D5D502E812EF0C7A98757E1E64BD904DCFC1F55967434677536C2061B998CAA25C98F55941CA64AD6AAFBA6D84D9A2D933789A7EC710947A2E6347F80F0174E7D5CCD62E9884DDFB3D64F56CC0A25E312D742F5512625C53007A2691C66CC4731073229CB70AD87176007B2849BF6121D438D0B4A87982633BB9679B865'

/** The same encoding around a plain LRC body. */
const PLAIN_LRC =
  '1EAA9479B9B1B2F55D3C1FBA78F5D4A5F89E8E6D9CEE13C014B42F5B76733FCBAC874682E6EF215DC26F794BF4698419CE05F850E63FCE974D997317B83741C656716071A6F9A906'

describe('decodeEncryptedSheet', () => {
  it('opens a word-timed sheet to its XML', async () => {
    const text = await decodeEncryptedSheet(WORD_TIMED)
    expect(text).toContain('<QrcInfos>')
    expect(text).toContain('LyricContent="[ti:Test]')
    // The word markers are what the whole feature exists for, so the assertion
    // names one rather than trusting the envelope alone.
    expect(text).toContain('[1000,2000]Is (1000,130)')
  })

  it('opens a plain LRC body the same way', async () => {
    // The encryption is the transport, not a sign of word timings: a track with
    // no QRC still arrives encrypted, and must still open.
    const text = await decodeEncryptedSheet(PLAIN_LRC)
    expect(text).toContain('[00:05.76]Is it so hard to say')
    expect(text).not.toContain('QrcInfos')
  })

  it('drops the block padding the cipher leaves behind', async () => {
    // Without trimming, the plaintext ends in NULs and every inflate attempt
    // fails on "trailing junk". The full body opening at all is the assertion.
    const text = await decodeEncryptedSheet(WORD_TIMED)
    expect(text).not.toContain('\u0000')
  })

  it('accepts a payload that arrived in lower case', async () => {
    const text = await decodeEncryptedSheet(WORD_TIMED.toLowerCase())
    expect(text).toContain('<QrcInfos>')
  })

  it('answers null rather than throwing on a body it cannot open', async () => {
    // A truncated envelope must degrade to "no sheet", not crash the overlay's
    // load, because the caller's fallback is a working lyric view.
    expect(await decodeEncryptedSheet('ZZZZ')).toBeNull()
    expect(await decodeEncryptedSheet('00112233445566')).toBeNull()
    expect(await decodeEncryptedSheet('0011223344556677')).toBeNull()
  })

  it('answers null for text that is not zlib at all', async () => {
    // Eight zero bytes decrypt to eight zero bytes, which is not a stream.
    expect(await decodeEncryptedSheet('0000000000000000')).toBeNull()
  })
})
