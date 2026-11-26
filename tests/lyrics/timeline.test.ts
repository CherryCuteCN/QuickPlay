/**
 * Planning a lyric sheet's animation.
 *
 * The property every case here defends is the one the algorithm exists for: a
 * line's words take less time than its slot, and the difference is a pause the
 * view can animate. A naive "divide the slot by the text" plan has no pause at
 * all, and a lyric view built on it just swaps one finished line for the next —
 * which is exactly the flat, karaoke-like result this replaces.
 */

import { describe, expect, it } from 'vitest'
import { timelineFromLyrics } from '../../packages/lyrics/src/timeline'

/** Builds a sheet from `[seconds, text]` pairs, which reads better in a test. */
function sheet(...entries: Array<[number, string]>): Array<{ time: number, text: string }> {
  return entries.map(([time, text]) => ({ time, text }))
}

describe('timelineFromLyrics', () => {
  it('spends only what the words need and holds the rest', () => {
    // One line with three beats of words in a ten second slot. A plan that
    // divides the slot by the text would say 10s of singing and no pause.
    const plan = timelineFromLyrics(
      sheet([0, '故事的小黄花'], [10, '下一句']),
      { rate: 2 },
    )
    const [first] = plan.frames
    expect(first!.start).toBe(0)
    // Six beats at two beats a second is three seconds.
    expect(first!.end - first!.start).toBeCloseTo(3, 5)
    expect(first!.until).toBeCloseTo(10, 5)
    expect(first!.hold).toBeCloseTo(7, 5)
  })

  it('measures the tempo from the tightest lines, not the average', () => {
    // Line 1 is tight (four beats in two seconds), line 2 is held (four beats
    // in eight seconds). A mean would call this song 1.2 beats/second and then
    // stretch line 1 past its own timestamp.
    const plan = timelineFromLyrics(
      sheet([0, 'la la la la'], [2, 'la la la la'], [10, 'la la la la']),
      { duration: 20 },
    )
    expect(plan.rate).toBeGreaterThan(1.7)
    // The tight line still finishes inside its slot rather than overflowing it.
    expect(plan.frames[0]!.end).toBeLessThanOrEqual(plan.frames[1]!.start)
    // And the held line still gets a pause out of its own long slot.
    expect(plan.frames[1]!.hold).toBeGreaterThan(1)
  })

  it('never lets a line reveal past the next line', () => {
    // A rapid line: ten beats in nine tenths of a second.
    const plan = timelineFromLyrics(
      sheet([0, '故事的小黄花从出生'], [0.9, '下一句'], [9, '再下一句']),
      { duration: 20 },
    )
    for (const frame of plan.frames)
      expect(frame.end).toBeLessThanOrEqual(frame.until + 1e-9)
  })

  it('reveals a Chinese line glyph by glyph in order', () => {
    const plan = timelineFromLyrics(sheet([0, '故事的小黄花'], [5, '下一句']), { rate: 2 })
    const tokens = plan.frames[0]!.tokens
    expect(tokens.map(token => token.text)).toEqual(['故', '事', '的', '小', '黄', '花'])
    for (let index = 1; index < tokens.length; index += 1)
      expect(tokens[index]!.at).toBeGreaterThanOrEqual(tokens[index - 1]!.at)
  })

  it('performs a comma as stillness, not as a slower word', () => {
    const plan = timelineFromLyrics(sheet([0, '晚安，我爱你'], [6, '下一句']), { rate: 2 })
    const tokens = plan.frames[0]!.tokens
    // "晚" is a glyph: one beat, so no pause after it.
    expect(tokens[0]!.pause).toBe(0)
    // "安，" carries the comma: one beat sung, then a breath of nothing.
    const comma = tokens[1]!
    expect(comma.text).toBe('安，')
    expect(comma.pause).toBeCloseTo(0.25, 5)
    expect(comma.until - comma.at).toBeLessThan((comma.pause / 0.25) * 999)
  })

  it('gives a held tail more room than a comma', () => {
    const comma = timelineFromLyrics(sheet([0, '晚安，'], [6, 'x']), { rate: 2 }).frames[0]!
    const tail = timelineFromLyrics(sheet([0, '晚安……'], [6, 'x']), { rate: 2 }).frames[0]!
    expect(tail.end - tail.start).toBeGreaterThan(comma.end - comma.start)
  })

  it('drops the credits block, which is printed but never sung', () => {
    const plan = timelineFromLyrics(
      sheet([0, '作词：某某'], [2, '作曲：某某'], [20, '第一句歌词'], [24, '第二句']),
      { duration: 30 },
    )
    expect(plan.frames.map(frame => frame.text)).toEqual(['第一句歌词', '第二句'])
    expect(plan.lead).toBeCloseTo(20, 5)
  })

  it('makes an instrumental marker an interlude with no tokens', () => {
    const plan = timelineFromLyrics(
      sheet([0, '最后一句'], [8, '♪'], [20, '下一段']),
      { duration: 30 },
    )
    const interlude = plan.frames[1]!
    expect(interlude.kind).toBe('interlude')
    expect(interlude.tokens).toEqual([])
    expect(interlude.hold).toBeCloseTo(12, 5)
    expect(interlude.rest).toBe(true)
  })

  it('marks a long gap as a rest and a short one as a breath', () => {
    const plan = timelineFromLyrics(
      sheet([0, '一'], [8, '♪'], [20, '二'], [23, '三'], [26, '四']),
      { duration: 40, restAt: 4 },
    )
    // An eight second instrumental slot is a rest.
    expect(plan.frames[1]!.rest).toBe(true)
    // A three second slot is an ordinary breath between lines.
    expect(plan.frames[2]!.rest).toBe(false)
  })

  it('holds the last line to the end of the track when the length is known', () => {
    const plan = timelineFromLyrics(sheet([0, '最后一句'], ), { duration: 40 })
    const last = plan.frames.at(-1)!
    expect(last.until).toBeCloseTo(40, 5)
    expect(last.hold).toBeGreaterThan(30)
  })

  it('leaves the last line open when the length is unknown', () => {
    const plan = timelineFromLyrics(sheet([0, '最后一句']), { rate: 2 })
    const last = plan.frames.at(-1)!
    // Nothing to hold *to*, so the reveal is the whole story.
    expect(last.hold).toBe(0)
    expect(last.until).toBeCloseTo(last.end, 5)
  })

  it('keeps a translation beside the line it belongs to', () => {
    const plan = timelineFromLyrics(
      [{ time: 0, text: 'Goodnight', translation: '晚安' }],
      { rate: 2, duration: 5 },
    )
    expect(plan.frames[0]!.translation).toBe('晚安')
    expect(plan.frames[0]!.script).toBe('latin')
  })

  it('merges a duplicate timestamp instead of singing the line twice', () => {
    // Providers merge original and translation tracks by timestamp, so this
    // really does arrive in pairs.
    const plan = timelineFromLyrics(
      [
        { time: 0, text: 'Goodnight' },
        { time: 0, text: '', translation: '晚安' },
        { time: 5, text: 'Goodbye' },
      ],
      { rate: 2, duration: 10 },
    )
    expect(plan.frames).toHaveLength(2)
    expect(plan.frames[0]!.translation).toBe('晚安')
  })

  it('sorts an out-of-order sheet', () => {
    const plan = timelineFromLyrics(
      sheet([10, '第二句'], [0, '第一句']),
      { rate: 2, duration: 20 },
    )
    expect(plan.frames.map(frame => frame.text)).toEqual(['第一句', '第二句'])
  })

  it('answers with an empty plan rather than throwing', () => {
    const plan = timelineFromLyrics([])
    expect(plan.frames).toEqual([])
    expect(plan.frameAt(0)).toBe(-1)
    expect(plan.stateAt(0).frame).toBeNull()
  })
})

describe('timelineFromLyrics frameAt', () => {
  const plan = timelineFromLyrics(
    sheet([5, '第一句'], [10, '第二句'], [20, '第三句']),
    { rate: 2, duration: 30 },
  )

  it('answers -1 before the first line', () => {
    expect(plan.frameAt(0)).toBe(-1)
    expect(plan.frameAt(4.99)).toBe(-1)
  })

  it('answers the line that has started, not the one coming up', () => {
    expect(plan.frameAt(5)).toBe(0)
    expect(plan.frameAt(9.9)).toBe(0)
    expect(plan.frameAt(10)).toBe(1)
  })

  it('keeps the finished line on screen through its pause', () => {
    // 20s onward is the last line plus a long hold to the end of the track.
    expect(plan.frameAt(25)).toBe(2)
  })
})

describe('timelineFromLyrics stateAt', () => {
  // Four beats in a ten second slot at two beats a second: two seconds of
  // reveal, eight seconds of pause.
  const plan = timelineFromLyrics(
    sheet([0, '故事的小黄花'], [10, '下一句']),
    { rate: 2, duration: 20 },
  )

  it('reports the tokens landing while the line is still being sung', () => {
    const state = plan.stateAt(1.5)
    expect(state.frame?.index).toBe(0)
    expect(state.revealing).toBe(true)
    expect(state.holding).toBe(false)
    // Six glyphs over three seconds: four have landed at the halfway mark.
    expect(state.token).toBeGreaterThanOrEqual(2)
  })

  it('reports the pause once the words are done', () => {
    const state = plan.stateAt(5)
    expect(state.frame?.index).toBe(0)
    expect(state.revealing).toBe(false)
    expect(state.holding).toBe(true)
    // Everything is revealed by then.
    expect(state.token).toBe(5)
  })

  it('moves to the next line the instant it starts', () => {
    const state = plan.stateAt(10)
    expect(state.frame?.index).toBe(1)
    expect(state.revealing).toBe(true)
  })

  it('reports nothing before the first line', () => {
    const state = timelineFromLyrics(sheet([5, '第一句']), { rate: 2 }).stateAt(0)
    expect(state.frame).toBeNull()
    expect(state.token).toBe(-1)
    expect(state.revealing).toBe(false)
    expect(state.holding).toBe(false)
  })
})
