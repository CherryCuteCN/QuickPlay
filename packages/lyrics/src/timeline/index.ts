/**
 * Public surface of the timing layer.
 *
 * Five stages, each its own module, run in this order by {@link timelineFromLyrics}:
 *
 * - `prepare` — clean the provider's sheet into lines worth planning.
 * - `pace` — measure the song's delivery rate, and how far each line may drift.
 * - `frame` + `reveal` — plan one line: when each token lights up and how long
 *   the finished line is held.
 * - `playhead` — answer "what is on screen at time `t`" for a render loop.
 *
 * `model` holds the shapes, `options` the defaults, `numbers` the arithmetic
 * they share. Each stage is importable on its own — a caller that already has a
 * cleaned sheet can start at `pace` — but the entry point callers want is
 * {@link timelineFromLyrics}.
 */

export type {
  LyricFrame,
  LyricFrameKind,
  LyricPhase,
  LyricPlayhead,
  LyricSourceLine,
  LyricSourceWord,
  LyricTimeline,
  LyricTimingOptions,
  LyricTokenFrame,
} from './model'

export { TIMING_DEFAULTS } from './options'
export { timelineFromLyrics } from './plan'
