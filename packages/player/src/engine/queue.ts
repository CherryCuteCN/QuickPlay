/**
 * Ordered list of tracks with a cursor.
 *
 * The queue knows nothing about audio. It only answers "what comes next", so
 * the playback mode's rules live in one place instead of inside the engine.
 *
 * The mode is one value, not two switches: `order`, `all`, `one`, `shuffle`.
 * That keeps the "what comes next" question decidable in a single branch — two
 * independent flags would leave combinations like random-and-stop whose answer
 * no surface could explain.
 */

import type { PlayMode } from '../model/mode'
import { loops, shuffles } from '../model/mode'
import type { PlayerTrack } from '../model/state'

/**
 * Re-stated from the model so callers keep importing it from either layer.
 *
 * The vocabulary lives beside the preference (which is what persists it), and
 * the queue only reads it — one definition keeps the two from drifting.
 */
export type { PlayMode }

export interface PlayerQueue {
  readonly tracks: readonly PlayerTrack[]
  /** Index of the active track, -1 while the queue is empty. */
  readonly index: number
  readonly mode: PlayMode
  /** Whether the queue is walking a shuffled order. */
  readonly shuffle: boolean
  /** Track at the cursor, null while the queue is empty. */
  current(): PlayerTrack | null
  /** Replaces the queue and moves the cursor to `start` (or 0). */
  replace(tracks: readonly PlayerTrack[], start?: number): PlayerTrack | null
  append(tracks: readonly PlayerTrack[]): void
  remove(id: string): PlayerTrack | null
  /** Advances the cursor, honouring the mode. Null at the end. */
  next(): PlayerTrack | null
  /**
   * The track `next()` would land on, without moving the cursor.
   *
   * Exists so the engine can warm the following track ahead of time: prefetching
   * has to ask the queue the same question auto-advance will ask later, or the
   * warmed stream would belong to a song that never plays.
   */
  peekNext(): PlayerTrack | null
  /**
   * Advances the cursor the way a *listener* asks for, ignoring `one`.
   *
   * Auto-advance and a deliberate skip are different intents: when a song ends
   * under single-loop the engine restarts it (and does so without the queue),
   * but pressing "next" must still move on. Sharing `next()` between the two
   * made the button dead under single-loop, which reads as a broken control.
   */
  skip(): PlayerTrack | null
  previous(): PlayerTrack | null
  /** Moves the cursor to an absolute index, clamped to the queue bounds. */
  jump(index: number): PlayerTrack | null
  setMode(mode: PlayMode): void
  clear(): void
}

export interface QueueOptions {
  mode?: PlayMode
}

export function createQueue(options: QueueOptions = {}): PlayerQueue {
  let tracks: PlayerTrack[] = []
  let index = -1
  let mode: PlayMode = options.mode ?? 'order'
  let order: number[] = []

  /**
   * Rebuilds the walking order from the tracks and the mode.
   *
   * `pinActive` keeps the song that is playing at the head of the shuffled
   * order: turning shuffle on mid-song must not skip that song, and the next
   * step must be one the listener has not just heard. A fresh lap of a shuffled
   * queue passes `false` — the track that just ended is the one thing the new
   * lap must *not* open with.
   */
  const rebuildOrder = (pinActive = true) => {
    order = tracks.map((_, position) => position)
    if (!shuffles(mode))
      return
    for (let cursor = order.length - 1; cursor > 0; cursor -= 1) {
      const swap = Math.floor(Math.random() * (cursor + 1))
      ;[order[cursor], order[swap]] = [order[swap]!, order[cursor]!]
    }
    const active = order.indexOf(index)
    if (pinActive && active > 0)
      [order[0], order[active]] = [order[active]!, order[0]!]
    else if (!pinActive && active === 0 && order.length > 1) {
      // The finished track landed first in the new permutation; move it to the
      // tail so the lap opens with a different song.
      [order[0], order[order.length - 1]] = [order[order.length - 1]!, order[0]!]
    }
  }

  const current = () => tracks[index] ?? null

  /**
   * Walks the cursor forward.
   *
   * `auto` is the difference between the two callers: auto-advance obeys `one`
   * and stays put (the engine restarts the song itself), while a skip always
   * moves — a listener pressing "next" under single-loop expects the next song,
   * not the same one from the top.
   */
  const advance = (auto: boolean): PlayerTrack | null => {
    if (tracks.length === 0)
      return null
    if (auto && mode === 'one')
      return current()
    const cursor = order.indexOf(index)
    if (cursor < order.length - 1) {
      index = order[cursor + 1]!
      return current()
    }
    if (loops(mode)) {
      // Another lap. Under shuffle the whole queue was already walked once, so
      // a fresh permutation is what "keep going at random" means — reusing the
      // old order would replay a memorised sequence on every lap. It is built
      // before the cursor moves so the track that just ended can be kept out of
      // the opening slot.
      if (shuffles(mode)) {
        rebuildOrder(false)
        index = order[0]!
        return current()
      }
      index = order[0]!
      return current()
    }
    return null
  }

  return {
    get tracks() {
      return tracks
    },
    get index() {
      return index
    },
    get mode() {
      return mode
    },
    get shuffle() {
      return shuffles(mode)
    },
    current,
    replace(nextTracks, start = 0) {
      tracks = [...nextTracks]
      index = tracks.length === 0 ? -1 : Math.min(Math.max(start, 0), tracks.length - 1)
      rebuildOrder()
      return current()
    },
    append(nextTracks) {
      tracks = [...tracks, ...nextTracks]
      rebuildOrder()
    },
    remove(id) {
      const position = tracks.findIndex(track => track.id === id)
      if (position === -1)
        return current()
      tracks = tracks.filter(track => track.id !== id)
      if (position < index)
        index -= 1
      else if (position === index)
        index = Math.min(index, tracks.length - 1)
      if (tracks.length === 0)
        index = -1
      rebuildOrder()
      return current()
    },
    next() {
      return advance(true)
    },
    peekNext() {
      if (tracks.length === 0)
        return null
      // Under single-loop auto-advance stays on the current song; the engine
      // restarts it without a new stream, so there is nothing to warm.
      if (mode === 'one')
        return current()
      const cursor = order.indexOf(index)
      if (cursor < order.length - 1)
        return tracks[order[cursor + 1]!] ?? null
      if (loops(mode)) {
        // The next lap is a new permutation, so which song opens it is not
        // knowable yet. Warming the current one is the safe answer: it is
        // already in the cache, and the prefetcher skips a duplicate.
        return current()
      }
      return null
    },
    skip() {
      return advance(false)
    },
    previous() {
      if (tracks.length === 0)
        return null
      const cursor = order.indexOf(index)
      if (cursor > 0) {
        index = order[cursor - 1]!
        return current()
      }
      if (loops(mode)) {
        index = order[order.length - 1]!
        return current()
      }
      return null
    },
    jump(target) {
      if (tracks.length === 0)
        return null
      index = Math.min(Math.max(target, 0), tracks.length - 1)
      return current()
    },
    setMode(next) {
      if (next === mode)
        return
      const wasShuffling = shuffles(mode)
      mode = next
      // The order only has to be rebuilt when shuffling starts, stops, or a lap
      // completes; leaving it alone otherwise keeps `previous()` walking back
      // through the list the listener has actually been hearing.
      if (wasShuffling || shuffles(mode))
        rebuildOrder()
    },
    clear() {
      tracks = []
      order = []
      index = -1
    },
  }
}
