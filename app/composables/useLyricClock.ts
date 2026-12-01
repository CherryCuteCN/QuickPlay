/**
 * The overlay's own clock.
 *
 * The capsule reports `currentTime` on `timeupdate`, about four times a second, so
 * every sample the overlay receives is a position that was true up to a quarter
 * second ago and moves in 250ms steps. Interpolating straight from each new sample
 * (`position + (now - at)`) means the whole line is yanked to a new basis four times
 * a second: the sweep jumps backwards and forwards by tens of milliseconds, every
 * glyph's arc target jumps with it, and the eye reads that as vibration even though
 * every individual frame is smooth.
 *
 * So the overlay keeps its own clock and treats each sample as *evidence*: time
 * advances at 1× locally, and a sample is absorbed by nudging the rate rather than by
 * moving the position. A large disagreement is a real jump (a seek, a track change, a
 * resume from pause) and is snapped, because slewing half a second of error would
 * look like the lyric dragging behind the voice.
 */

import type { LyricPlayhead, LyricTimeline } from '@quickplay/lyrics'
import type { LyricClock } from '#shared/lyrics'

/** How hard a sample's error is absorbed, in seconds of rate per second of error. */
const CLOCK_SLEW = 2.2
/** Largest rate correction, so the sweep never visibly speeds up or slows down. */
const CLOCK_SLEW_CAP = 0.06
/** An error past this is a jump, not sampling noise — snap instead of slewing. */
const CLOCK_SNAP = 0.35

export function useLyricClock(input: {
  clock: Ref<LyricClock | null>
  status: Ref<'idle' | 'loading' | 'ready' | 'empty' | 'failed'>
  timeline: Ref<LyricTimeline>
  /** The playhead the template renders. Only updated when the *structure* changes. */
  playhead: Ref<LyricPlayhead>
}) {
  /** The playhead in seconds, advanced each frame. */
  let now = 0
  /** Local playback rate, 1 with a small correction while catching up to a sample. */
  let rate = 1
  let seeded = false
  /** The playhead the last painted frame used, so nothing reads a stale one. */
  let live: LyricPlayhead = input.playhead.value
  /** What the last painted frame looked like structurally, for the cheap diff. */
  let painted = ''

  /**
   * How long the frame just painted took, in seconds, clamped to a plausible range.
   *
   * Every eased value in the view is integrated against it rather than stepped by a
   * fixed fraction: a "× 0.22 per frame" filter is a different time constant on a
   * 120 Hz panel than on a 60 Hz one, and that mismatch is why the same animation
   * looked crisp on one display and syrupy on another. A resumed tab or a long task
   * can report a multi-second gap, so the step is capped — feeding a stall to a
   * spring as a single jump is worse than simply not animating it.
   */
  let frameDt = 1 / 60
  /** Timestamp of the last painted frame, in the animation frame's own clock. */
  let frameAt = 0

  /** The continuous time the last frame painted at, for the breath's phase. */
  const seconds = (): number => now
  const delta = (): number => frameDt
  /** The head the last frame used, for the motion engine. */
  const head = (): LyricPlayhead => live

  function clampSeconds(value: number, duration: number): number {
    return duration > 0 ? Math.min(value, duration) : value
  }

  function advance(sample: LyricClock): number {
    if (!sample.playing) {
      seeded = false
      now = sample.position
      rate = 1
      return now
    }
    // `at` is Date.now(), so the target has to be measured on the same clock. The
    // animation-frame timestamp is a different origin and would seek the line to the
    // end of the song on the first paint.
    const target = sample.position + Math.max(0, Date.now() - sample.at) / 1000
    if (!seeded) {
      seeded = true
      now = target
      rate = 1
      return clampSeconds(now, sample.duration)
    }

    now += frameDt * rate
    const error = target - now
    if (Math.abs(error) > CLOCK_SNAP) {
      // A seek, a loop, a track change: land on it. Slewing this would draw the line
      // in the wrong place for half a second, which is worse than a jump nobody sees
      // because the timestamp moved with it.
      now = target
      rate = 1
    }
    else {
      // Absorb the residual by running a hair fast or slow. A proportional term only —
      // an integral one would wind up during a pause and overshoot after the next
      // resume.
      rate = 1 + Math.max(-CLOCK_SLEW_CAP, Math.min(CLOCK_SLEW_CAP, error * CLOCK_SLEW))
    }
    return clampSeconds(now, sample.duration)
  }

  /** Marks the start of a frame and returns nothing; `frameDt` is read from here. */
  function beginFrame(stamp: number): void {
    // A first frame has nothing to compare against, and a resumed tab can report a
    // multi-second gap; both are clamped to one plausible frame instead of being fed
    // to a spring as a huge step.
    frameDt = frameAt === 0 ? 1 / 60 : Math.min(1 / 20, Math.max(0, (stamp - frameAt) / 1000))
    if (frameDt === 0)
      frameDt = 1 / 60
    frameAt = stamp
  }

  function structural(next: LyricPlayhead): string {
    return `${next.frame?.index ?? -1}|${next.phase}|${next.token}`
  }

  /**
   * Re-derives the playhead from the clock.
   *
   * Returns true when the *structure* moved — a new line, phase, or token — which is
   * the only time the reactive playhead is written. Writing it every frame would
   * reconcile the whole line just to move a gradient, which is what made the sweep
   * step.
   */
  function paint(): boolean {
    const sample = input.clock.value
    if (!sample || input.status.value !== 'ready')
      return false
    const seconds = advance(sample)
    const next = input.timeline.value.stateAt(seconds)
    live = next
    const sign = structural(next)
    if (sign === painted)
      return false
    painted = sign
    input.playhead.value = next
    return true
  }

  /** Forces the next paint to republish, for a sheet that just arrived. */
  function invalidate(): void {
    painted = ''
  }

  return {
    seconds,
    delta,
    head,
    beginFrame,
    paint,
    invalidate,
  }
}

export type LyricClockState = ReturnType<typeof useLyricClock>
