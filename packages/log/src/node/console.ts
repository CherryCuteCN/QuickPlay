/**
 * Console sink for the main process.
 *
 * In development the terminal is where a failure is read; in a packaged app
 * stdout is usually invisible, which is exactly why the file sink exists beside
 * this one. The console copy keeps debug output honest — it shows the same
 * redacted record the file gets, never the original.
 *
 * The writer is injectable because the main process also *captures* `console.*`
 * into the bus: a sink that called `console.error` would feed its own output
 * back in. Passing the untouched original methods breaks that loop.
 */

import type { LogSink } from '../bus'
import { formatRecord, type LogRecord } from '../model'

type ConsoleMethod = 'debug' | 'info' | 'warn' | 'error'

/** The subset of `console` this sink writes to. */
export interface ConsoleWriter {
  debug: (...args: unknown[]) => void
  info: (...args: unknown[]) => void
  warn: (...args: unknown[]) => void
  error: (...args: unknown[]) => void
}

export interface ConsoleSinkOptions {
  /** Only write records at or above this level to the console. Default `debug`. */
  level?: LogRecord['level']
  /** Where lines go. Defaults to the global `console`. */
  writer?: ConsoleWriter
}

const LEVEL_ORDER = ['debug', 'info', 'warn', 'error'] as const

function methodFor(record: LogRecord): ConsoleMethod {
  return record.level === 'debug' ? 'debug' : record.level
}

export function createConsoleSink(options: ConsoleSinkOptions = {}): LogSink {
  const floor = LEVEL_ORDER.indexOf(options.level ?? 'debug')
  const writer = options.writer ?? console

  return {
    write(record: LogRecord): void {
      if (LEVEL_ORDER.indexOf(record.level) < floor)
        return
      writer[methodFor(record)](formatRecord(record))
    },
  }
}
