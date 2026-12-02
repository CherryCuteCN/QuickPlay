/**
 * The recent-records ring, which is what the crash window reads.
 *
 * A crash is reported after the fact, so the interesting records are the ones
 * just before it. Holding a bounded tail in memory means the window can show the
 * lead-up even when writing the log file was itself what failed (a full disk, a
 * permissions problem), which is exactly when a file-only design shows nothing.
 */

import type { LogRecord } from './model'

export interface LogBufferOptions {
  /** Records kept. Oldest are dropped first. Default 500. */
  capacity?: number
}

export type LogBufferListener = (record: LogRecord) => void

export interface LogBuffer {
  /** Appends a record, dropping the oldest when full. */
  push: (record: LogRecord) => void
  /** Oldest first. A copy, so a caller cannot mutate the ring. */
  snapshot: () => LogRecord[]
  /** Subscribes to live records; returns the unsubscribe function. */
  subscribe: (listener: LogBufferListener) => () => void
  clear: () => void
  readonly size: number
}

export function createLogBuffer(options: LogBufferOptions = {}): LogBuffer {
  const capacity = Math.max(1, Math.floor(options.capacity ?? 500))
  const records: LogRecord[] = []
  const listeners = new Set<LogBufferListener>()

  function push(record: LogRecord): void {
    records.push(record)
    if (records.length > capacity)
      records.splice(0, records.length - capacity)
    for (const listener of listeners) {
      try {
        listener(record)
      }
      catch {
        // A broken subscriber must not stop the record from reaching the rest.
      }
    }
  }

  return {
    push,
    snapshot: () => [...records],
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    clear() {
      records.length = 0
    },
    get size() {
      return records.length
    },
  }
}
