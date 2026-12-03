/**
 * Replaying a performance the platform timed, versus planning one from text.
 *
 * This is the distinction the whole lyric view turns on. A line-timed sheet
 * (LRC) says only where a line starts, so the view has to *guess* its rhythm
 * from the words and the song's tempo. A word-timed sheet (QQ's QRC) says where
 * every word starts and stops, so there is nothing to guess — and the view must
 * not guess anyway, because a guessed rhythm is what made a line land early or
 * late against a singer who had already been measured.
 */

import { describe, expect, it } from 'vitest'
import { timelineFromLyrics } from '../../packages/lyrics/src'

/** A line the platform timed word by word. */
function timedLine(
  time: number,
  text: string,
  words: Array<[string, number, number]>,
): { time: number, text: string, words: Array<{ text: string, start: number, end: number }> } {
  return {
    time,
    text,
    words: words.map(([word, start, end]) => ({ text: word, start, end })),
  }
}

describe('word-timed lines', () => {
  // "Is it so hard to say" with the sheet's own windows. The tempo of this sheet
  // is genuinely uneven — "hard" is held twice as long as "so" — which is
  // exactly what an estimated plan cannot reproduce.
  const plan = timelineFromLyrics(
    [
      timedLine(1, 'Is it so hard to say', [
        ['Is ', 1, 1.13],
        ['it ', 1.13, 1.25],
        ['so ', 1.25, 1.354],
        ['hard ', 1.354, 1.635],
        ['to ', 1.635, 1.912],
        ['say', 1.912, 2.105],
      ]),
      { time: 4, text: 'Next line' } as { time: number, text: string },
    ],
    { duration: 20 },
  )

  it('lights each word at the platform\'s own time', () => {
    const tokens = plan.frames[0]!.tokens
    expect(tokens.map(token => token.text)).toEqual(['Is', 'it', 'so', 'hard', 'to', 'say'])
    expect(tokens[0]!.at).toBeCloseTo(1, 5)
    expect(tokens[3]!.at).toBeCloseTo(1.354, 5)
    expect(tokens[5]!.at).toBeCloseTo(1.912, 5)
  })

  it('stops each word when the platform says it stops', () => {
    // "hard" is 281ms of a line whose words average 130ms. An estimated reveal
    // would spread them evenly and lose that; the sheet is the whole point.
    const tokens = plan.frames[0]!.tokens
    expect(tokens[3]!.until - tokens[3]!.at).toBeCloseTo(0.281, 5)
    expect(tokens[2]!.until - tokens[2]!.at).toBeCloseTo(0.104, 5)
  })

  it('ends the line on its last word, not on the estimate', () => {
    expect(plan.frames[0]!.end).toBeCloseTo(2.105, 5)
  })

  it('keeps the gap to the next line as hold', () => {
    // The reveal stops at 2.105 and the next line starts at 4, so the view has
    // 1.9 seconds of animated pause — the number a line-level plan cannot know.
    expect(plan.frames[0]!.hold).toBeCloseTo(4 - 2.105, 5)
  })

  it('is not affected by the tempo estimate at all', () => {
    // A forced rate would reshape an estimated line completely. A timed line
    // must be identical either way, because the platform already answered.
    const measured = timelineFromLyrics(
      [timedLine(1, 'Is it', [['Is ', 1, 1.13], ['it ', 1.13, 1.25]])],
      { duration: 20 },
    )
    const forced = timelineFromLyrics(
      [timedLine(1, 'Is it', [['Is ', 1, 1.13], ['it ', 1.13, 1.25]])],
      { rate: 30, duration: 20 },
    )
    expect(forced.frames[0]!.tokens.map(token => token.at))
      .toEqual(measured.frames[0]!.tokens.map(token => token.at))
  })

  it('measures the song tempo from the timed lines', () => {
    // A timed line gives `words / weight` with no held note folded in, so the
    // measured rate is the delivery itself rather than a slot average.
    const timed = timelineFromLyrics([timedLine(0, 'Is it so hard to say', [
      ['Is ', 0, 0.13], ['it ', 0.13, 0.25], ['so ', 0.25, 0.354],
      ['hard ', 0.354, 0.635], ['to ', 0.635, 0.912], ['say', 0.912, 1.105],
    ])], { duration: 10 })
    // Six syllables in 1.105 seconds.
    expect(timed.rate).toBeGreaterThan(4.5)
    expect(timed.rate).toBeLessThan(6.5)
  })
})

describe('aligning timed words with drawn tokens', () => {
  it.each([
    ['晚安，朋友', ['晚安', '朋友']],
    ['きみのこと', ['きみ', 'のこと']],
    ['너를 사랑해', ['너를', '사랑해']],
  ] as const)('sweeps through grouped markers in %s', (text, [first, second]) => {
    const plan = timelineFromLyrics([
      timedLine(0, text, [[first, 0, 1], [second, 1.5, 3]]),
    ], { duration: 5 })
    const { tokens, end } = plan.frames[0]!

    expect(tokens[1]).toMatchObject({ at: 0.5, until: 1 })
    expect(tokens[2]!.at).toBe(1.5)
    expect(end).toBe(3)
    expect(plan.stateAt(0.75)).toMatchObject({ token: 1, progress: 0.5 })
    expect(plan.stateAt(1.25)).toMatchObject({ token: 1, progress: 1 })
    expect(plan.stateAt(2).fill).toBeGreaterThan(plan.stateAt(1.25).fill)
    expect(plan.stateAt(2).fill).toBeLessThan(1)
  })

  it('estimates a line when a matching prefix leaves sung text untimed', () => {
    const plan = timelineFromLyrics([
      timedLine(0, '我爱你', [['我', 0, 0.25]]),
    ], { duration: 3, rate: 2 })

    expect(plan.frames[0]!.tokens.map(token => token.at)).toEqual([0, 0.5, 1])
    expect(plan.stateAt(0.75)).toMatchObject({ token: 1, progress: 0.5 })
  })

  it('matches precomposed timestamps to decomposed accented text', () => {
    const plan = timelineFromLyrics([
      timedLine(0, 'Cafe\u0301', [['Café', 0.5, 2]]),
    ], { duration: 4 })

    expect(plan.frames[0]!.tokens).toMatchObject([{ text: 'Cafe\u0301', at: 0.5, until: 2 }])
  })

  it('joins a word the sheet split across two markers', () => {
    // A sheet can time a syllable inside a drawn word. The token must cover all
    // of its markers rather than collapsing to the first.
    const plan = timelineFromLyrics(
      [timedLine(0, 'Wanderlust', [['Wan', 0, 0.2], ['derlust', 0.2, 0.9]])],
      { duration: 10 },
    )
    const [token] = plan.frames[0]!.tokens
    expect(token!.text).toBe('Wanderlust')
    expect(token!.at).toBe(0)
    expect(token!.until).toBeCloseTo(0.9, 5)
  })

  it('ignores the space the sheet glues onto a word', () => {
    // The sheet writes "Is " with a trailing space because it times the space
    // too. The token is "Is", and the renderer supplies the gap.
    const plan = timelineFromLyrics(
      [timedLine(0, 'Is it', [['Is ', 0, 0.2], ['it', 0.2, 0.4]])],
      { duration: 10 },
    )
    expect(plan.frames[0]!.tokens.map(token => token.text)).toEqual(['Is', 'it'])
  })

  it('falls back to estimating when the timings cannot be matched', () => {
    // A sheet in a different normalisation would otherwise render a line of
    // simultaneous words, which is worse than a guessed rhythm.
    const plan = timelineFromLyrics(
      [{
        time: 0,
        text: '我爱你',
        words: [{ text: 'unrelated', start: 0, end: 0.5 }, { text: 'nonsense', start: 0.5, end: 1 }],
      }],
      { duration: 10, rate: 2 },
    )
    const tokens = plan.frames[0]!.tokens
    expect(tokens).toHaveLength(3)
    // An estimated reveal spaces them out instead of stacking them at zero.
    expect(new Set(tokens.map(token => token.at)).size).toBe(3)
  })
})

describe('line ends the platform declared', () => {
  it('ends an untimed line where the sheet says, not at the next line', () => {
    // A line-timed sheet knows the line ends at 1.2s even though nothing follows
    // until 8s. Using the next line's start would hold the reveal for the whole
    // gap, which is the drift a real interlude exposes.
    const plan = timelineFromLyrics(
      [{ time: 1, text: '故事的小黄花', end: 2.2 }, { time: 8, text: '下一句' }],
      { duration: 20, rate: 2 },
    )
    expect(plan.frames[0]!.end).toBeLessThanOrEqual(2.2)
    expect(plan.frames[0]!.hold).toBeCloseTo(8 - 2.2, 5)
  })

  it('still never reveals past the next line', () => {
    // A sheet that contradicts itself — a declared end beyond the next line —
    // must not let one line run into another.
    const plan = timelineFromLyrics(
      [{ time: 0, text: '很长的一句', end: 30 }, { time: 2, text: '下一句' }],
      { duration: 20, rate: 2 },
    )
    expect(plan.frames[0]!.end).toBeLessThanOrEqual(2)
  })
})
