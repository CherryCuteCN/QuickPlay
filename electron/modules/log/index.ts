/**
 * The log bus the whole main process writes through.
 *
 * Constructed once, at module load, so the first lines of boot — before `app` is
 * ready and before the user-data path exists — are already captured in the
 * in-memory ring. The file sink is attached later, once
 * `app.getPath('userData')` is available; the ring is what a crash report is
 * built from, and the file is the long-term record from that point on. Losing
 * the first hundred milliseconds from the *file* is the right trade for never
 * losing them from a crash report.
 *
 * Nothing outside this module may call `console.error` directly in the main
 * process: a line that bypasses the bus is neither redacted nor reported.
 */

import { app } from 'electron'
import { join } from 'node:path'
import { createLogBus, type Logger, type LogBus } from '@quickplay/log'
import { createConsoleSink, createFileSink, type ConsoleWriter, type FileSink } from '@quickplay/log/node'

const VERBOSE_ARGUMENT = '--verbose'
const LOG_FILE = 'quickplay.log'
/**
 * How long a record may sit in memory before it is written.
 *
 * Short enough that a `tail -f` still looks live and a crash loses at most a
 * fraction of a second, long enough to batch a burst of lines into one append.
 */
const WRITE_INTERVAL_MS = 250

/**
 * The terminal methods as they were before {@link captureConsole} replaced them.
 *
 * The console sink writes through these, not through `console.*`. Without the
 * split, the sink's own output would be captured back into the bus and every
 * line would recursively duplicate itself. The methods are bound at module load,
 * which is before `captureConsole` can replace them.
 */
const terminal: ConsoleWriter = {
  debug: console.debug.bind(console),
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
}

let bus: LogBus | null = null
let fileSinkInstalled = false
let filePath: string | null = null
let fileSink: FileSink | null = null

/** The process-wide bus. Safe to call before `app` is ready. */
export function logBus(): LogBus {
  bus ??= createLogBus({
    level: process.argv.includes(VERBOSE_ARGUMENT) ? 'debug' : 'info',
    capacity: 800,
    sinks: [createConsoleSink({ writer: terminal })],
  })
  return bus
}

/** A logger for one subsystem, e.g. `logger('tray')`. */
export function logger(scope: string): Logger {
  return logBus().logger(scope)
}

/**
 * Attaches the file sink under the app's user-data directory.
 *
 * Called once `app` is ready. Before that the path does not exist, and a crash
 * during startup is reported from the ring, not from a file.
 */
export function installLogFile(): string | null {
  if (fileSinkInstalled)
    return filePath
  try {
    const file = join(app.getPath('userData'), 'logs', LOG_FILE)
    // Batched: a busy main process (captured `console.*` from Electron and the
    // providers included) logs several lines a second, and one synchronous
    // append per line is a real cost on the event loop. Anything still buffered
    // is written by `flushLogFile`, which runs on quit and before a report.
    const sink = createFileSink({ file, bufferMs: WRITE_INTERVAL_MS })
    logBus().addSink(sink)
    fileSink = sink
    fileSinkInstalled = true
    filePath = file
    // `before-quit` covers a normal quit; this covers a path that skips it
    // (`app.exit`, a diagnostic run, a signal) so the last interval is never lost.
    process.on('exit', flushLogFile)
    logger('log').info('Log file opened', { file })
    return file
  }
  catch (error) {
    // A missing user-data directory is not fatal: the ring still feeds the
    // crash report and the terminal still shows the session.
    logger('log').error('Log file unavailable', { error })
    return null
  }
}

/**
 * Writes everything buffered to disk now.
 *
 * Used before the process exits and by the crash path: a report is built from
 * the ring, but the *file* the report points at must not be missing the last
 * lines that led to the failure.
 */
export function flushLogFile(): void {
  fileSink?.flush()
}

/** The path the file sink writes to, or null when it could not be opened. */
export function logFilePath(): string | null {
  return fileSinkInstalled ? filePath : null
}

/**
 * Routes `console.*` in the main process into the bus.
 *
 * Third-party code (Electron itself, the provider clients) logs through
 * `console`; without this, exactly the lines leading up to a failure would be
 * missing from the crash report. The record is not forwarded to the original
 * method as well — the console sink already prints it — so a record below the
 * bus threshold (`console.debug` at the default `info` level) is dropped from the
 * terminal too. That is the point of a single log path, and `--verbose` restores
 * it.
 */
export function captureConsole(): void {
  const target = logBus()
  for (const method of ['debug', 'info', 'warn', 'error', 'log'] as const) {
    const level = method === 'log' ? 'info' : method
    console[method] = (...args: unknown[]) => {
      const [first, ...rest] = args
      const message = typeof first === 'string' ? first : String(first)
      const detail = rest.length > 0 ? rest : undefined
      target.record(level, 'console', message, detail)
    }
  }
}
