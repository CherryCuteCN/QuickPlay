/**
 * A rotating log file.
 *
 * The app is tray-resident and may run for weeks, so the file cannot simply grow:
 * once it passes {@link FileSinkOptions.maxBytes} it is rotated to `<name>.1` and
 * a fresh file starts. One previous generation is kept — enough to cover "what
 * happened just before the app was restarted", without turning a bug report into
 * a directory dump.
 *
 * Every write is synchronous and swallows its own failure on purpose: logging is
 * called from paths that are already handling an error, and a full disk must not
 * be able to turn a handled failure into a crash.
 */

import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import type { LogSink } from '../bus'
import { formatRecord, type LogRecord } from '../model'

export interface FileSinkOptions {
  /** Absolute path of the current (non-rotated) log file. */
  file: string
  /** Rotate once the file reaches this size. Default 2 MiB. */
  maxBytes?: number
}

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024

export interface FileSink extends LogSink {
  /** The file this sink writes to. */
  readonly file: string
}

export function createFileSink(options: FileSinkOptions): FileSink {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const rotated = `${options.file}.1`
  let ready = false

  function ensureDirectory(): boolean {
    if (ready)
      return true
    try {
      mkdirSync(dirname(options.file), { recursive: true })
      ready = true
    }
    catch {
      // The directory is missing and could not be made; every write below will
      // fail on its own and be swallowed, so there is nothing to report here.
    }
    return ready
  }

  function rotateIfNeeded(): void {
    if (!existsSync(options.file))
      return
    try {
      if (statSync(options.file).size < maxBytes)
        return
      // `rename` over an existing rotated file would fail on Windows, so the old
      // generation is removed first.
      if (existsSync(rotated))
        rmSync(rotated, { force: true })
      renameSync(options.file, rotated)
    }
    catch {
      // Cannot rotate (locked or removed); keep appending rather than lose lines.
    }
  }

  return {
    file: options.file,
    write(record: LogRecord): void {
      if (!ensureDirectory())
        return
      try {
        rotateIfNeeded()
        appendFileSync(options.file, `${formatRecord(record)}\n`, 'utf8')
      }
      catch {
        // Disk full, file locked, or the path turned into a directory.
      }
    },
  }
}
