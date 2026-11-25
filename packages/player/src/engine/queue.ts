/**
 * Ordered list of tracks with a cursor.
 *
 * The queue knows nothing about audio. It only answers "what comes next", so
 * repeat and shuffle rules live in one place instead of inside the engine.
 */

import type { PlayerTrack } from '../model/state'

export type RepeatMode = 'off' | 'all' | 'one'

export interface PlayerQueue {
  readonly tracks: readonly PlayerTrack[]
  /** Index of the active track, -1 while the queue is empty. */
  readonly index: number
  readonly repeat: RepeatMode
  readonly shuffle: boolean
  /** Track at the cursor, null while the queue is empty. */
  current(): PlayerTrack | null
  /** Replaces the queue and moves the cursor to `start` (or 0). */
  replace(tracks: readonly PlayerTrack[], start?: number): PlayerTrack | null
  append(tracks: readonly PlayerTrack[]): void
  remove(id: string): PlayerTrack | null
  /** Advances the cursor, honouring repeat and shuffle. Null at the end. */
  next(): PlayerTrack | null
  previous(): PlayerTrack | null
  /** Moves the cursor to an absolute index, clamped to the queue bounds. */
  jump(index: number): PlayerTrack | null
  setRepeat(mode: RepeatMode): void
  setShuffle(enabled: boolean): void
  clear(): void
}

export interface QueueOptions {
  repeat?: RepeatMode
  shuffle?: boolean
}

export function createQueue(options: QueueOptions = {}): PlayerQueue {
  let tracks: PlayerTrack[] = []
  let index = -1
  let repeat: RepeatMode = options.repeat ?? 'off'
  let shuffle = options.shuffle ?? false
  let order: number[] = []

  const rebuildOrder = () => {
    order = tracks.map((_, position) => position)
    if (!shuffle) return
    for (let cursor = order.length - 1; cursor > 0; cursor -= 1) {
      const swap = Math.floor(Math.random() * (cursor + 1))
      ;[order[cursor], order[swap]] = [order[swap]!, order[cursor]!]
    }
    // Keep the active track at the head so shuffle never skips it.
    const active = order.indexOf(index)
    if (active > 0) [order[0], order[active]] = [order[active]!, order[0]!]
  }

  const current = () => tracks[index] ?? null

  return {
    get tracks() {
      return tracks
    },
    get index() {
      return index
    },
    get repeat() {
      return repeat
    },
    get shuffle() {
      return shuffle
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
      if (position === -1) return current()
      tracks = tracks.filter(track => track.id !== id)
      if (position < index) index -= 1
      else if (position === index) index = Math.min(index, tracks.length - 1)
      if (tracks.length === 0) index = -1
      rebuildOrder()
      return current()
    },
    next() {
      if (tracks.length === 0) return null
      if (repeat === 'one') return current()
      const cursor = order.indexOf(index)
      if (cursor < order.length - 1) {
        index = order[cursor + 1]!
        return current()
      }
      if (repeat === 'all') {
        index = order[0]!
        return current()
      }
      return null
    },
    previous() {
      if (tracks.length === 0) return null
      const cursor = order.indexOf(index)
      if (cursor > 0) {
        index = order[cursor - 1]!
        return current()
      }
      if (repeat === 'all') {
        index = order[order.length - 1]!
        return current()
      }
      return null
    },
    jump(target) {
      if (tracks.length === 0) return null
      index = Math.min(Math.max(target, 0), tracks.length - 1)
      return current()
    },
    setRepeat(mode) {
      repeat = mode
    },
    setShuffle(enabled) {
      shuffle = enabled
      rebuildOrder()
    },
    clear() {
      tracks = []
      order = []
      index = -1
    },
  }
}
