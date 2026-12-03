/**
 * Keeps crash reports on disk so a failure survives the process.
 *
 * The window shows a report immediately, but the process may exit a frame later
 * (a fatal error, a kill) — and the user may never have pressed "copy". Two
 * layers answer "what happened?" on the next launch:
 *
 *     logs/last-crash.json                 the most recent *real* failure
 *     logs/crash/crash-<stamp>-<id>.json   an archive, newest `maxFiles` kept
 *
 * The archive is what makes the pair useful. A renderer `console.error` used to
 * overwrite the single `last-crash.json`, so a genuine fatal at 3am was gone by
 * morning under an unrelated page error; now the fatal is archived and the
 * pointer only moves for a failure worth starting on.
 */

import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import type { CrashReport, CrashSource } from '@quickplay/log'
import { logger } from '../log/index.js'

const REPORT_FILE = 'last-crash.json'
const ARCHIVE_DIR = 'crash'
const ARCHIVE_PREFIX = 'crash-'
const DEFAULT_MAX_FILES = 10

/**
 * Sources worth moving the `last-crash.json` pointer for.
 *
 * `web` and `renderer` are recoverable and often fire in bursts after one bad
 * deploy; archiving them is still useful, but they must not become "the crash".
 */
const PRIMARY_SOURCES: readonly CrashSource[] = ['startup', 'main']

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0')
}

/** `2026-12-02T13-51-07.284` — local time, dashes so the name is portable. */
function stamp(time: number): string {
  const date = new Date(time)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`
    + `.${pad(date.getMilliseconds(), 3)}`
}

/** The folder the log and the crash reports live in, or null before it exists. */
export function crashLogFolder(): string | null {
  try {
    return join(app.getPath('userData'), 'logs')
  } catch {
    return null
  }
}

/** The pointer file, or null when `userData` is not available yet. */
export function crashReportPath(): string | null {
  const folder = crashLogFolder()
  return folder ? join(folder, REPORT_FILE) : null
}

/** The archive folder, or null when `userData` is not available yet. */
export function crashArchiveFolder(): string | null {
  const folder = crashLogFolder()
  return folder ? join(folder, ARCHIVE_DIR) : null
}

/**
 * Deletes the oldest archived reports beyond `maxFiles`.
 *
 * The name starts with the wall-clock stamp, so a lexical sort is age order.
 */
function pruneArchive(folder: string, maxFiles: number): void {
  let names: string[]
  try {
    names = readdirSync(folder)
  } catch {
    return
  }
  const reports = names
    .filter(name => name.startsWith(ARCHIVE_PREFIX) && name.endsWith('.json'))
    .sort()
  const excess = reports.length - maxFiles
  for (let index = 0; index < excess; index += 1) {
    const name = reports[index]
    if (name === undefined)
      continue
    try {
      rmSync(join(folder, name), { force: true })
    } catch {
      // Locked or already gone; the next report prunes again.
    }
  }
}

export interface PersistOptions {
  /** Archived reports kept. Default 10. */
  maxFiles?: number
}

/**
 * Writes the report, replacing the pointer when the failure is a primary one.
 *
 * Never throws: the caller is a crash handler, and losing the file must not
 * replace the failure being reported with a different one.
 */
export function persistCrashReport(report: CrashReport, options: PersistOptions = {}): string | null {
  const folder = crashArchiveFolder()
  if (!folder)
    return null

  const file = join(folder, `${ARCHIVE_PREFIX}${stamp(report.time)}-${report.id.slice(0, 8)}.json`)
  try {
    mkdirSync(folder, { recursive: true })
    writeFileSync(file, JSON.stringify(report, null, 2), 'utf8')
    pruneArchive(folder, Math.max(1, Math.floor(options.maxFiles ?? DEFAULT_MAX_FILES)))
  } catch (error) {
    // The window still has the report in memory; only the next launch loses it.
    logger('crash').warn('Could not archive the crash report', { error })
  }

  if (!PRIMARY_SOURCES.includes(report.source))
    return file

  const pointer = crashReportPath()
  if (!pointer)
    return file
  try {
    mkdirSync(dirname(pointer), { recursive: true })
    writeFileSync(pointer, JSON.stringify(report, null, 2), 'utf8')
  } catch (error) {
    logger('crash').warn('Could not write the crash report to disk', { error })
  }
  return file
}
