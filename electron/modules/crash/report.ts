/**
 * Turns a failure into a {@link CrashReport}.
 *
 * The report is built from the in-memory ring, not by reading the log file back:
 * a crash often *is* the log file failing to be written (a full disk, a file
 * locked by another process), and re-reading it at the moment the process is
 * damaged is the least reliable thing to do. The ring holds the newest records,
 * which is what a reader actually needs.
 */

import { randomUUID } from 'node:crypto'
import { app } from 'electron'
import {
  formatRecord,
  redactText,
  sanitizeCrashText,
  type CrashReport,
  type CrashSource,
  type LogRecord,
} from '@quickplay/log'
import { logBus, logFilePath, logger } from '../log/index.js'

/** How many trailing records a report carries. Enough for context, not a dump. */
const MAX_REPORT_LINES = 200

export interface CrashInput {
  source: CrashSource
  /** One line naming what happened. */
  summary: string
  /** Stack, reason, or reason code; may be null. */
  detail?: string | null
  fatal?: boolean
  exitCode?: number
}

export function buildCrashReport(input: CrashInput): CrashReport {
  const records = logBus().snapshot()
  const tail = records.slice(Math.max(0, records.length - MAX_REPORT_LINES))

  return {
    id: randomUUID(),
    time: Date.now(),
    source: input.source,
    fatal: input.fatal ?? false,
    exitCode: input.exitCode ?? 1,
    summary: redactText(input.summary).split('\n')[0] ?? '',
    detail: sanitizeCrashText(input.detail),
    log: tail.map(renderLine),
    environment: {
      app: app.getVersion(),
      electron: process.versions.electron ?? '',
      chrome: process.versions.chrome ?? '',
      node: process.versions.node ?? '',
      platform: `${process.platform} ${process.arch}`,
    },
    logFile: logFilePath(),
  }
}

function renderLine(record: LogRecord): string {
  return formatRecord(record)
}

/**
 * Turns an unknown thrown value into a summary/detail pair.
 *
 * V8's stack is used as-is: it names the function and the line, which is what
 * makes the report actionable. Only the first line becomes the summary, because
 * the window's headline is one line. Neither field is redacted here — the caller
 * redacts both once they are assembled into a report, so this stays a pure
 * conversion from an unknown thrown value to text.
 */
export function describeThrown(error: unknown): { summary: string, detail: string | null } {
  if (error instanceof Error) {
    const summary = `${error.name}: ${error.message}`.split('\n')[0].slice(0, 300)
    return { summary, detail: error.stack ?? null }
  }
  const text = typeof error === 'string' ? error : safeString(error)
  return { summary: text.split('\n')[0].slice(0, 300), detail: text }
}

function safeString(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value)
  }
  catch {
    return String(value)
  }
}

/** Logs the report's headline so the file and the window agree on one line. */
export function recordCrash(report: CrashReport): void {
  logger('crash').error(`${report.source} failed: ${report.summary}`, {
    report: report.id,
    fatal: report.fatal,
  })
}
