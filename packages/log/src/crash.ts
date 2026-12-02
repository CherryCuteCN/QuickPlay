/**
 * The crash window's payload.
 *
 * The main process builds this after a failure and hands it to a renderer, so it
 * is a plain, JSON-safe shape shared by both sides — no `Error` instance, no
 * Electron handle. Everything in it has already been through the redactor.
 */

import { formatTimestamp } from './model'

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
  /** The stack or the process-gone reason; already redacted. */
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

/** The readable text the window shows and the "copy" button copies. */
export function formatCrashReport(report: CrashReport): string {
  const env = report.environment
  const head = [
    `QuickPlay ${env.app} (Electron ${env.electron}, Chrome ${env.chrome}, Node ${env.node})`,
    `平台 ${env.platform}`,
    `时间 ${formatTimestamp(report.time)}`,
    `来源 ${report.source}`,
    `报告编号 ${report.id}`,
  ]
  if (report.logFile)
    head.push(`日志文件 ${report.logFile}`)

  return [
    head.join('\n'),
    '',
    '──── 错误 ────',
    report.summary,
    ...(report.detail ? ['', report.detail] : []),
    '',
    '──── 日志 ────',
    ...(report.log.length > 0 ? report.log : ['(没有可用的日志记录)']),
  ].join('\n')
}
