/**
 * The crash window's payload.
 *
 * The main process builds this after a failure and hands it to a renderer, so it
 * is a plain, JSON-safe shape shared by both sides — no `Error` instance, no
 * Electron handle. Everything in it has already been through the redactor.
 */

import { formatTimestamp } from './model'
import { redactText } from './redact'

/** Where the failure was noticed. */
export type CrashSource
  /** The app failed while starting up, before any window existed. */
  = | 'startup'
  /** An uncaught exception or rejection in the main process. */
    | 'main'
  /** A renderer process went away (OOM, crash, kill). */
    | 'renderer'
  /** A renderer reported an error through `console.error` / `window.onerror`. */
    | 'web'
  /** A child process (GPU, utility, network) went away. */
    | 'child'

export interface CrashReport {
  /** Stable id, also used as the report file name. */
  id: string
  /** Epoch milliseconds the report was created. */
  time: number
  source: CrashSource
  /**
   * True when the process cannot be trusted to keep running.
   *
   * A main-process exception leaves the app in an unknown state, so the window is
   * the only thing between the failure and an exit, and closing it exits. A dead
   * renderer or a failed child process is recoverable, so the window is
   * informational and closing it returns to the app.
   */
  fatal: boolean
  /** Process exit code to use when `fatal`. */
  exitCode: number
  /** One-line headline, e.g. `renderer crashed (oom)` or `TypeError: x is undefined`. */
  summary: string
  /** The stack or the process-gone reason; already redacted and bounded. */
  detail: string | null
  /** The redacted log tail at the moment of the failure, oldest first. */
  log: string[]
  /** Versions and platform, so a report is useful without asking. */
  environment: {
    app: string
    electron: string
    chrome: string
    node: string
    platform: string
  }
  /** Where the full log file lives on this machine, if it could be written. */
  logFile: string | null
}

/** Ceiling on the persisted stack, which can quote a whole request body. */
const MAX_DETAIL_LENGTH = 8000

/**
 * Redacts and bounds a free-text failure field.
 *
 * A report is written beside the log and its text is what a native dialog
 * shows, so it leaves the process exactly like a log line does — and an
 * exception message routinely quotes the request that failed
 * (`?qm_keyst=…`, a signed url, an e-mail). Records that go through the bus are
 * redacted there; these fields are built before that, so they are redacted here.
 */
export function sanitizeCrashText(text: string | null | undefined): string | null {
  if (text === null || text === undefined || text === '')
    return null
  const redacted = redactText(text)
  return redacted.length <= MAX_DETAIL_LENGTH
    ? redacted
    : `${redacted.slice(0, MAX_DETAIL_LENGTH)}… (truncated)`
}

/** The readable text the window shows and the "copy" button copies. */
export function formatCrashReport(report: CrashReport): string {
  const env = report.environment
  const head = [
    `QuickPlay ${env.app} (Electron ${env.electron}, Chrome ${env.chrome}, Node ${env.node})`,
    `Platform ${env.platform}`,
    `Time ${formatTimestamp(report.time)}`,
    `Source ${report.source}`,
    `Report ID ${report.id}`,
  ]
  if (report.logFile)
    head.push(`Log file ${report.logFile}`)

  return [
    head.join('\n'),
    '',
    '──── Error ────',
    report.summary,
    ...(report.detail ? ['', report.detail] : []),
    '',
    '──── Log ────',
    ...(report.log.length > 0 ? report.log : ['(No log records available)']),
  ].join('\n')
}
