/**
 * Reading a finished plan at one instant.
 *
 * `frameAt` and `stateAt` are the two calls a render loop makes, and they are
 * the only place that compares the playhead against the plan. Keeping them out
 * of the planner means the loop's hot path is a binary search over frames plus
 * one walk over a single line's tokens — nothing about tempo, text, or options.
 */

import type { LyricFrame, LyricPhase, LyricPlayhead } from './model'
import { clamp } from './numbers'

/** The playhead before the first line, or on a track with no words at all. */
export function idle(): LyricPlayhead {
  return {
    frame: null,
    token: -1,
    revealing: false,
    holding: false,
    // No line is on screen, so the view is in its indicator state by
    // definition — this is what an intro renders, and what an outro falls into
    // after the last line clears.
    phase: 'dots',
    progress: 0,
    fill: 0,
  }
}

/** The view over one finished plan. */
export interface Playhead {
  /** The last frame that has started, or -1 before the first line. */
  frameAt(time: number): number
  /** Everything a renderer needs at one instant. */
  stateAt(time: number): LyricPlayhead
}

/** Builds the two lookups over a plan's frames. */
export function createPlayhead(frames: readonly LyricFrame[]): Playhead {
  /** The last frame that has started, or -1 before the first line. */
  function frameIndexAt(time: number): number {
    // Binary search, because this runs on every animation frame.
    let low = 0
    let high = frames.length - 1
    let found = -1
    while (low <= high) {
      const middle = (low + high) >> 1
      if (frames[middle]!.start <= time) {
        found = middle
        low = middle + 1
      }
      else {
        high = middle - 1
      }
    }
    return found
  }

  return {
    // In a gap the answer is the line that just finished rather than the one
    // coming up: that is what a lyric view is still showing during the hold.
    frameAt: frameIndexAt,
    stateAt(time: number): LyricPlayhead {
      const index = frameIndexAt(time)
      if (index < 0)
        return idle()
      const frame = frames[index]!

      // The last token to have *started* revealing. `progress` then describes
      // how far through that token we are, which is what a continuous fill
      // needs: a stepped renderer would only ask "finished yet?", but Apple
      // Music's gradient sweeps the word it is currently on.
      let token = -1
      for (let cursor = frame.tokens.length - 1; cursor >= 0; cursor -= 1) {
        if (frame.tokens[cursor]!.at <= time) {
          token = cursor
          break
        }
      }
      const progress = token < 0 ? 0 : tokenProgress(frame.tokens[token]!, time)

      // One decision, three looks. `dotsAt` is where the finished line clears
      // and the indicator takes over; before that the line is still the subject.
      const phase: LyricPhase = time < frame.end
        ? 'revealing'
        : time < frame.dotsAt
          ? 'holding'
          : 'dots'

      return {
        frame,
        token,
        revealing: phase === 'revealing',
        holding: phase === 'holding',
        phase,
        // A finished line is fully drawn; a line with nothing to sing has no
        // progress to report at all.
        progress: frame.tokens.length === 0
          ? 0
          : phase === 'revealing' ? progress : 1,
        fill: frameFill(frame, time),
      }
    },
  }
}

/** How far through one token's reveal `time` is, 0..1. */
function tokenProgress(token: LyricFrame['tokens'][number], time: number): number {
  const width = Math.max(token.until - token.at, 1e-6)
  return clamp((time - token.at) / width, 0, 1)
}

/**
 * How much of the line is filled, 0..1, weighted by syllables.
 *
 * A long word is worth more of the line than a short one — the same weighting
 * the reveal itself uses. Each token contributes its own local progress, which
 * is why the line fills smoothly rather than one whole glyph at a time.
 */
function frameFill(frame: LyricFrame, time: number): number {
  let total = 0
  let filled = 0
  for (const token of frame.tokens) {
    total += token.weight
    filled += token.weight * tokenProgress(token, time)
  }
  return total > 0 ? clamp(filled / total, 0, 1) : 0
}
