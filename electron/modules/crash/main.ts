/**
 * Everything that turns a failure into a visible message.
 *
 * There is no custom window: the report goes to the OS's own error box. A
 * tray-only app that dies leaves no window and no Dock icon, so a native dialog
 * is the one surface that is guaranteed to exist and to be drawn by the system
 * rather than by the code that just failed.
 *
 * Sources, all through one path:
 *
 * - an uncaught exception in the main process (fatal — the process ends after
 *   the reader dismisses the box),
 * - an unhandled promise rejection (shown, but the app keeps running),
 * - a renderer that went away — OOM, crash, or a kill,
 * - a child process (GPU, utility, network) that went away,
 * - an error a renderer reported through `console.error`.
 *
 * Every one builds a redacted report, writes it beside the log, records one line,
 * and shows the box. The log is the record; the box is the notification.
 */

import { app, dialog, type WebContents } from 'electron'
import { formatCrashReport, type CrashReport, type CrashSource } from '@quickplay/log'
import { flushLogFile, logger } from '../log/index.js'
import { buildCrashReport, describeThrown, recordCrash } from './report.js'
import { crashLogFolder, persistCrashReport } from './store.js'

/** Box title, per source. Kept short — the OS clips long titles. */
const BOX_TITLE = 'QuickPlay encountered a problem'

let installed = false
let reporting = false
/** Set once the app has been asked to quit; teardown is not a failure. */
let shuttingDown = false
/** The most recent report, returned when a duplicate arrives mid-report. */
let latest: CrashReport | null = null

export function installCrashHandlers(): void {
  if (installed)
    return
  installed = true

  app.on('before-quit', () => {
    shuttingDown = true
    // A batched write may still be in memory when the user quits normally.
    flushLogFile()
  })

  process.on('uncaughtException', (error) => {
    report(describeThrown(error), { source: 'main', fatal: true, exitCode: 1 })
  })

  process.on('unhandledRejection', (reason) => {
    // A rejected promise nobody awaited is a bug, but not necessarily a dead
    // process: it is reported and the app keeps running.
    report(describeThrown(reason), { source: 'main', fatal: false })
  })

  app.on('render-process-gone', (_event, contents, details) => {
    report(
      {
        summary: `${windowName(contents)}: renderer process exited (${details.reason}) with code ${details.exitCode}`,
        detail: describeRendererGone(details),
      },
      { source: 'renderer', fatal: false },
    )
  })

  app.on('child-process-gone', (_event, details) => {
    // A clean exit, or any exit while the app is closing, is teardown, not a
    // failure — reporting it would put a dialog over the window being closed.
    if (details.reason === 'clean-exit' || shuttingDown)
      return
    report(
      { summary: `Child process exited (${details.type}, ${details.reason}) with code ${details.exitCode}`, detail: null },
      { source: 'child', fatal: false },
    )
  })
}

/**
 * Attaches the per-window listener that forwards renderer errors.
 *
 * Called by every window-creating module. A sandboxed preload cannot write files
 * or show a dialog, so `console.error` in a renderer is the only signal it can
 * offer.
 */
export function watchRendererErrors(contents: WebContents, label: string): void {
  contents.on('console-message', (details: Electron.Event<Electron.WebContentsConsoleMessageEventParams>) => {
    if (details.level !== 'error')
      return
    const source = details.sourceId ? `${details.sourceId}:${details.lineNumber}` : null
    report(
      { summary: `${label}: ${truncate(details.message, 300)}`, detail: source },
      { source: 'web', fatal: false },
    )
  })
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`
}

function windowName(contents: WebContents): string {
  try {
    const url = contents.getURL()
    if (!url)
      return 'Window'
    const { pathname } = new URL(url)
    return pathname === '/' ? 'Main window' : `Window ${pathname}`
  }
  catch {
    return 'Window'
  }
}

function describeRendererGone(details: Electron.RenderProcessGoneDetails): string | null {
  if (details.reason === 'oom')
    return 'The system terminated the renderer process because it ran out of memory.'
  if (details.reason === 'crashed')
    return 'The renderer process crashed.'
  if (details.reason === 'killed')
    return 'The renderer process was terminated by the task manager or the system.'
  return `The process exited with code ${details.exitCode} (${details.reason}).`
}

interface ReportOptions {
  source: CrashSource
  fatal: boolean
  exitCode?: number
}

/**
 * How many non-fatal reports may raise a native box in one window.
 *
 * A page that throws on every render (or an OOM loop in a child process) used to
 * queue one modal box per error, and `showErrorBox` is synchronous and modal —
 * the app becomes unclosable. Past this many, the failure is still recorded and
 * archived; only the interruption stops.
 */
const MAX_BOXES_PER_WINDOW = 3
const BOX_WINDOW_MS = 60_000

let boxCount = 0
let boxWindowStart = 0

/** True when this report may raise a box without burying the user in them. */
function boxAllowed(fatal: boolean): boolean {
  if (fatal)
    return true
  const now = Date.now()
  if (now - boxWindowStart > BOX_WINDOW_MS) {
    boxWindowStart = now
    boxCount = 0
  }
  if (boxCount >= MAX_BOXES_PER_WINDOW)
    return false
  boxCount += 1
  return true
}

/**
 * Builds, persists, logs, and shows one report.
 *
 * Re-entrancy guard: a failure inside this path must not recurse into itself.
 */
function report(
  described: { summary: string, detail: string | null },
  options: ReportOptions,
): CrashReport | null {
  if (reporting) {
    logger('crash').warn('Ignoring a duplicate report while handling a crash', { summary: described.summary })
    return latest
  }
  reporting = true
  try {
    // The report is built from the ring, but the file it points at must carry
    // the lines that led here — a batched write may still be in memory.
    flushLogFile()
    latest = buildCrashReport({ ...described, ...options })
    recordCrash(latest)
    persistCrashReport(latest)
    if (boxAllowed(latest.fatal))
      showReport(latest)
    else
      logger('crash').warn('Error dialog limit reached. This error was logged only.', { report: latest.id, source: latest.source })
  }
  catch (error) {
    // Last resort. The log bus may be what just failed, so this cannot go through
    // it — but the box must still appear, so it is tried directly too.
    try {
      dialog.showErrorBox(BOX_TITLE, `${described.summary}\n\nLog folder:\n${crashLogFolder() ?? '(unavailable)'}`)
    }
    catch {
      console.error('[crash] Could not show the error dialog', error, described.summary)
    }
  }
  finally {
    reporting = false
  }
  return latest
}

/**
 * Puts the report in front of the reader with the OS's own error box.
 *
 * `showErrorBox` is synchronous and modal, which is what makes it reliable here:
 * it is drawn by the OS rather than by our renderer, so it appears even when the
 * renderer is the thing that died. It is called from a microtask (never inside
 * the failing stack) so a failure while the app is still starting up does not
 * deadlock on an event loop that has not begun.
 */
function showReport(report: CrashReport): void {
  const message = `${report.summary}\n\nLog folder:\n${crashLogFolder() ?? '(unavailable)'}`
  logger('crash').info('Showing the error dialog', { report: report.id, source: report.source, fatal: report.fatal })

  setImmediate(() => {
    try {
      dialog.showErrorBox(BOX_TITLE, message)
    }
    catch (error) {
      console.error('[crash] Could not show the error dialog', error)
    }
    // A fatal report is the app's last act: once the reader dismisses the box,
    // there is nothing left to return to.
    if (report.fatal && exitOnFatal)
      quitAfterCrash(report.exitCode)
  })
}

function quitAfterCrash(code: number): void {
  shuttingDown = true
  // `exit` rather than `quit`: the normal quit path runs `before-quit` handlers
  // that may depend on state the crash already invalidated.
  app.exit(code)
}

/**
 * Keeps a fatal report from ending the process.
 *
 * Only for `--verify-crash`: that check has to observe the fatal path (report
 * built, box requested) and still finish its own assertions, which a real exit
 * would prevent. Never called from the app itself.
 */
export function suppressFatalExit(): void {
  exitOnFatal = false
}

let exitOnFatal = true

/**
 * Reports a startup failure.
 *
 * Startup is the one phase with no window to recover into: a half-installed app
 * would be an invisible process, so the box is shown and the app exits after it.
 */
export function reportStartupFailure(error: unknown): void {
  const described = describeThrown(error)
  report({ summary: `Startup failed: ${described.summary}`, detail: described.detail }, {
    source: 'startup',
    fatal: true,
    exitCode: 1,
  })
}

/** The full report text, for a caller that wants it outside the dialog. */
export function latestCrashText(): string | null {
  return latest ? formatCrashReport(latest) : null
}
