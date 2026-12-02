/**
 * A size-rotated log file with a bounded set of generations.
 *
 * The app is tray-resident and may run for weeks, so the file cannot simply grow:
 * once it passes {@link FileSinkOptions.maxBytes} it is rotated to a name that
 * carries the moment of rotation —
 *
 *     quickplay.log                      the live file, always the same path
 *     quickplay.log.2026-12-02T13-51-07.284   the previous generation
 *
 * The stamp is local time with the colons replaced by dashes, so Windows accepts
 * the name and a plain lexicographic sort puts the generations in age order.
 * Only the newest {@link FileSinkOptions.maxFiles} are kept — enough to answer
 * "what happened just before this started", without turning a bug report into a
 * directory dump. Naming them after the fact is the point: a user who says "it
 * broke yesterday" hands over a file that says when it was written.
 *
 * Writes are synchronous and swallow their own failure on purpose: logging is
 * called from paths that are already handling an error, and a full disk must not
 * be able to turn a handled failure into a crash.
 */

import { appendFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { LogSink } from '../bus'
import { formatRecord, type LogRecord } from '../model'

export interface FileSinkOptions {
  /** Absolute path of the current (non-rotated) log file. */
  file: string
  /** Rotate once the file reaches this size. Default 2 MiB. */
  maxBytes?: number
  /**
   * Rotated generations kept beside the live file. Default 3; `0` keeps none.
   *
   * Every generation is bounded by `maxBytes`, so the folder never exceeds
   * roughly `maxBytes * (maxFiles + 1)`.
   */
  maxFiles?: number
  /**
   * How long a record may wait in memory before it reaches the disk.
   *
   * `0` (the default) writes every record through immediately. A positive value
   * batches them, which turns one syscall per line into one per interval — worth
   * it when a busy process logs several lines a second. Anything still buffered
   * when the process exits is written by {@link FileSink.flush}.
   */
  bufferMs?: number
  /** Records held before an early flush, whatever the interval. Default 128. */
  maxBufferedRecords?: number
  /** Clock override, for tests. */
  now?: () => number
}

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024
const DEFAULT_MAX_FILES = 3
const DEFAULT_MAX_BUFFERED_RECORDS = 128

/** How much more the file may grow before a rotation that failed is retried. */
const ROTATION_RETRY_BYTES = 64 * 1024

export interface FileSink extends LogSink {
  /** The file this sink writes to. */
  readonly file: string
  /** Writes everything buffered now. Safe to call at any time; never throws. */
  flush: () => void
  /** Flushes, stops the timer, and switches to writing through from now on. */
  close: () => void
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0')
}

/**
 * `2026-12-02T13-51-07.284` — the rotation stamp, in local time.
 *
 * Local because the person reading the directory is the person whose clock it
 * must match; dashes instead of colons because Windows forbids them in a name.
 */
function rotationStamp(time: number): string {
  const date = new Date(time)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`
    + `.${pad(date.getMilliseconds(), 3)}`
}

export function createFileSink(options: FileSinkOptions): FileSink {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const maxFiles = Math.max(0, Math.floor(options.maxFiles ?? DEFAULT_MAX_FILES))
  const bufferMs = Math.max(0, options.bufferMs ?? 0)
  const maxBuffered = Math.max(1, Math.floor(options.maxBufferedRecords ?? DEFAULT_MAX_BUFFERED_RECORDS))
  const now = options.now ?? (() => Date.now())

  const directory = dirname(options.file)
  const prefix = `${basename(options.file)}.`

  let ready = false
  let closed = false
  /** Bytes in the live file, tracked here so a write costs one syscall. */
  let bytesWritten = 0
  let sized = false
  /** Size at which a failed rotation is retried, so it cannot retry per line. */
  let nextRotation = maxBytes
  let pending: string[] = []
  let timer: ReturnType<typeof setTimeout> | null = null

  function ensureDirectory(): boolean {
    if (ready)
      return true
    try {
      mkdirSync(directory, { recursive: true })
      ready = true
    }
    catch {
      // The directory is missing and could not be made; every write below will
      // fail on its own and be swallowed, so there is nothing to report here.
    }
    return ready
  }

  /** Seeds the byte counter from the file on disk, which a previous run wrote. */
  function ensureSized(): void {
    if (sized)
      return
    sized = true
    try {
      bytesWritten = statSync(options.file).size
    }
    catch {
      bytesWritten = 0
    }
  }

  /**
   * A free generation name for `time`.
   *
   * Two rotations inside the same millisecond are possible when a burst arrives
   * after a long stall, so a counter is appended rather than overwriting.
   */
  function generationName(time: number): string {
    const stem = `${options.file}.${rotationStamp(time)}`
    if (!existsSync(stem))
      return stem
    for (let index = 2; index < 1000; index += 1) {
      const candidate = `${stem}-${index}`
      if (!existsSync(candidate))
        return candidate
    }
    return `${stem}-${process.pid}`
  }

  /** Deletes the oldest generations beyond `maxFiles`. */
  function pruneGenerations(): void {
    let names: string[]
    try {
      names = readdirSync(directory)
    }
    catch {
      return
    }
    // The stamp sorts lexicographically, so an ascending sort is age order.
    const generations = names.filter(name => name.startsWith(prefix)).sort()
    const excess = generations.length - maxFiles
    for (let index = 0; index < excess; index += 1) {
      const name = generations[index]
      if (name === undefined)
        continue
      try {
        rmSync(join(directory, name), { force: true })
      }
      catch {
        // Locked or already gone; the next rotation tries again.
      }
    }
  }

  function rotateIfNeeded(): void {
    if (bytesWritten < nextRotation)
      return
    try {
      if (existsSync(options.file))
        renameSync(options.file, generationName(now()))
    }
    catch {
      // Cannot rotate (locked or removed); keep appending rather than lose
      // lines, and wait for more growth before trying again so a permanently
      // locked file does not cost a syscall per record.
      nextRotation = bytesWritten + Math.max(ROTATION_RETRY_BYTES, Math.floor(maxBytes / 4))
      return
    }
    bytesWritten = 0
    sized = true
    nextRotation = maxBytes
    pruneGenerations()
  }

  function writeThrough(lines: readonly string[]): void {
    if (lines.length === 0)
      return
    if (!ensureDirectory())
      return
    ensureSized()
    const chunk = `${lines.join('\n')}\n`
    // Before the append, so the live file always exists after a write: rotating
    // afterwards would rename it away and leave nothing for `tail -f` to follow
    // until the next line. The check uses the counter rather than a `stat`, so a
    // write costs one syscall instead of three.
    rotateIfNeeded()
    try {
      appendFileSync(options.file, chunk, 'utf8')
      bytesWritten += Buffer.byteLength(chunk)
      sized = true
    }
    catch {
      // Disk full, file locked, or the path turned into a directory.
    }
  }

  function flush(): void {
    if (pending.length === 0)
      return
    const lines = pending
    pending = []
    writeThrough(lines)
  }

  function schedule(): void {
    if (closed || bufferMs === 0 || timer !== null)
      return
    timer = setTimeout(() => {
      timer = null
      flush()
    }, bufferMs)
    // A pending flush must never be the reason the process stays alive.
    timer.unref()
  }

  return {
    file: options.file,
    flush,
    close(): void {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      closed = true
      flush()
    },
    write(record: LogRecord): void {
      pending.push(formatRecord(record))
      if (closed || bufferMs === 0 || pending.length >= maxBuffered) {
        flush()
        return
      }
      schedule()
    },
  }
}
