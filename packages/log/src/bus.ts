/**
 * The one place records are produced.
 *
 * A bus owns the recent-record ring (for the crash window), the level threshold,
 * and the sinks (the file, the console). Everything that logs — the main
 * process, a renderer's error console, the provider layer — writes through a
 * logger obtained from here, so redaction happens exactly once and nothing can
 * reach a file unredacted.
 */

import { createLogBuffer, type LogBuffer, type LogBufferOptions } from './buffer'
import { levelRank, meetsLevel, type LogLevel, type LogRecord } from './model'
import { redactText, redactValue } from './redact'

/** Where finished records go. A sink must never throw; a throwing sink is dropped. */
export interface LogSink {
  write: (record: LogRecord) => void
}

export interface Logger {
  readonly scope: string
  debug: (message: string, detail?: unknown) => void
  info: (message: string, detail?: unknown) => void
  warn: (message: string, detail?: unknown) => void
  error: (message: string, detail?: unknown) => void
}

export interface LogBusOptions extends LogBufferOptions {
  /** Records below this level are dropped before they reach a sink. Default `info`. */
  level?: LogLevel
  sinks?: readonly LogSink[]
  /** Clock override, for tests. */
  now?: () => number
}

export interface LogBus {
  /** A logger that writes every record under `scope`. */
  logger: (scope: string) => Logger
  /** Writes one already-formed record; redaction is applied here. */
  record: (level: LogLevel, scope: string, message: string, detail?: unknown) => void
  /** The last records, oldest first. A copy. */
  snapshot: () => LogRecord[]
  subscribe: LogBuffer['subscribe']
  /** Raises or lowers the threshold at runtime (a `--verbose` switch). */
  setLevel: (level: LogLevel) => void
  /** Adds a sink after construction, e.g. once a file path is known. */
  addSink: (sink: LogSink) => void
  /** True when a record at `level` would be kept. */
  enabled: (level: LogLevel) => boolean
}

export function createLogBus(options: LogBusOptions = {}): LogBus {
  const buffer = createLogBuffer({ capacity: options.capacity })
  const now = options.now ?? (() => Date.now())
  const sinks = [...(options.sinks ?? [])]
  let threshold: LogLevel = options.level ?? 'info'

  function record(level: LogLevel, scope: string, message: string, detail?: unknown): void {
    if (!meetsLevel(level, threshold))
      return
    const entry: LogRecord = {
      time: now(),
      level,
      scope,
      message: redactText(message),
    }
    if (detail !== undefined)
      entry.detail = redactValue(detail)
    buffer.push(entry)
    for (const sink of sinks) {
      try {
        sink.write(entry)
      }
      catch {
        // A failing sink must not take the caller down with it — the reason it
        // failed is usually the thing being logged.
      }
    }
  }

  function logger(scope: string): Logger {
    return {
      scope,
      debug: (message, detail) => record('debug', scope, message, detail),
      info: (message, detail) => record('info', scope, message, detail),
      warn: (message, detail) => record('warn', scope, message, detail),
      error: (message, detail) => record('error', scope, message, detail),
    }
  }

  return {
    logger,
    record,
    snapshot: buffer.snapshot,
    subscribe: buffer.subscribe,
    setLevel(level) {
      threshold = level
    },
    addSink(sink) {
      sinks.push(sink)
    },
    enabled(level) {
      return levelRank(level) >= levelRank(threshold)
    },
  }
}
