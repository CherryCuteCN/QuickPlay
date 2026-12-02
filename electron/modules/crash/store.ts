/**
 * Keeps the last report on disk so a failure survives the process.
 *
 * The window shows the report immediately, but the process may exit a frame
 * later (a fatal error, a kill) — and the user may never have pressed "copy".
 * One JSON file beside the log is enough to answer "what happened?" on the next
 * launch, and it is rewritten on every crash so it never grows.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import type { CrashReport } from '@quickplay/log'
import { logger } from '../log/index.js'

const REPORT_FILE = 'last-crash.json'

export function crashReportPath(): string | null {
  try {
    return join(app.getPath('userData'), 'logs', REPORT_FILE)
  }
  catch {
    return null
  }
}

/** The folder the log and the last report live in, or null before it exists. */
export function crashLogFolder(): string | null {
  try {
    return join(app.getPath('userData'), 'logs')
  }
  catch {
    return null
  }
}

/** Writes the report, replacing the previous one. Never throws. */
export function persistCrashReport(report: CrashReport): void {
  const file = crashReportPath()
  if (!file)
    return
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(report, null, 2), 'utf8')
  }
  catch (error) {
    // The window still has the report in memory; only the next launch loses it.
    logger('crash').warn('崩溃报告无法写入磁盘', { error })
  }
}
