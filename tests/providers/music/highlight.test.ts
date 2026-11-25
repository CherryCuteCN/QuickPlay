/**
 * Chorus detection from timed lyrics.
 *
 * The whole point of this module is to answer "where does the chorus start" for
 * a platform that declares nothing, so the cases below are the ways a real lyric
 * track fools a naive repeat-detector: a credits block that repeats a name, a
 * pre-chorus that returns before the chorus does, and a through-composed song
 * with no repetition at all.
 */

import { describe, expect, it } from 'vitest'
import { chorusFromLyrics } from '../../../packages/providers/src/music/highlight'

/** A lyric track is built as `[seconds, text]` pairs; the tests read better that way. */
function lines(...entries: Array<[number, string]>) {
  return entries.map(([time, text]) => ({ time, text }))
}

describe('chorusFromLyrics', () => {
  it('takes the run that repeats most often, not the first line that repeats', () => {
    // The pre-chorus ("你会等待还是离开") returns twice; the chorus four times.
    // Anchoring on the first repeated line would put the marker a verse early.
    const lyric = lines(
      [0, '晴天 - 周杰伦'],
      [29.2, '故事的小黄花'],
      [56.7, '为你翘课的那一天'],
      [77.9, '你会等待还是离开'],
      [84.9, '刮风这天我试过握着你手'],
      [90.4, '但偏偏雨渐渐大到我看你不见'],
      [98.8, '还要多久我才能在你身边'],
      [105.4, '等到放晴的那天也许我会比较好一点'],
      [154.9, '为你翘课的那一天'],
      [176.0, '你会等待还是离开'],
      [182.9, '刮风这天我试过握着你手'],
      [188.4, '但偏偏雨渐渐大到我看你不见'],
      [196.9, '还要多久我才能在你身边'],
      [203.4, '等到放晴的那天也许我会比较好一点'],
      [238.4, '刮风这天我试过握着你手'],
      [241.9, '但偏偏雨渐渐大到我看你不见'],
      [245.6, '还要多久我才能够在你身边'],
      [249.0, '等到放晴那天也许我会比较好一点'],
    )

    const found = chorusFromLyrics(lyric)

    expect(found).not.toBeNull()
    expect(found!.at).toBeCloseTo(84.9, 1)
    expect(found!.source).toBe('lyric')
  })

  it('does not mistake the credits block for a chorus', () => {
    // Credits repeat their own labels and come first, so both of the obvious
    // shortcuts — "first repeated line" and "earliest repeat" — land here.
    const lyric = lines(
      [2.2, '作词：周杰伦'],
      [4.5, '作曲：周杰伦'],
      [6.7, '编曲：周杰伦'],
      [9.0, '制作人：周杰伦'],
      [40, '第一段主歌第一句'],
      [48, '第一段主歌第二句'],
      [70, '副歌第一句'],
      [78, '副歌第二句'],
      [100, '第二段主歌第一句'],
      [108, '第二段换了个说法'],
      [130, '副歌第一句'],
      [138, '副歌第二句'],
    )

    expect(chorusFromLyrics(lyric)?.at).toBeCloseTo(70, 1)
  })

  it('answers at the first chorus even when later copies are what proved it', () => {
    const lyric = lines(
      [30, '副歌第一句'],
      [38, '副歌第二句'],
      [90, '副歌第一句'],
      [98, '副歌第二句'],
    )

    expect(chorusFromLyrics(lyric)?.at).toBeCloseTo(30, 1)
  })

  it('anchors on the block when the whole verse–chorus unit returns', () => {
    // The limitation worth knowing: when the verse and chorus repeat as one unit
    // (common in Chinese pop), the run that recurs is the block, not the chorus
    // alone, and the honest anchor is the block's own first line. This is why a
    // platform-declared position outranks the lyric guess.
    const lyric = lines(
      [40, '主歌第一句'],
      [48, '主歌第二句'],
      [70, '副歌第一句'],
      [78, '副歌第二句'],
      [110, '主歌第一句'],
      [118, '主歌第二句'],
      [140, '副歌第一句'],
      [148, '副歌第二句'],
    )

    expect(chorusFromLyrics(lyric)?.at).toBeCloseTo(40, 1)
  })

  it('refuses a song with no repetition instead of guessing', () => {
    // Through-composed: every line appears once. There is no honest answer here,
    // and a marker at a random line is worse than no marker.
    const lyric = lines(
      [25, '第一句'],
      [33, '第二句'],
      [41, '第三句'],
      [49, '第四句'],
    )

    expect(chorusFromLyrics(lyric)).toBeNull()
  })

  it('ignores repetition inside the intro', () => {
    // A hook that repeats inside the first 20s is an intro vamp, not the chorus.
    const lyric = lines(
      [2, '嘿 嘿 嘿'],
      [8, '嘿 嘿 嘿'],
      [45, '第一段主歌'],
      [53, '第二句'],
    )

    expect(chorusFromLyrics(lyric)).toBeNull()
  })

  it('tolerates an empty lyric track', () => {
    expect(chorusFromLyrics([])).toBeNull()
  })
})
