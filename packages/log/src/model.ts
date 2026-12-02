/**
 * What one log record is, before it becomes a line of text.
 *
 * Kept separate from the writing so the same record can be rendered for a file
 * (one line, greppable), for the crash window (readable), and for the console
 * (whatever the platform inspector likes) without any of them re-parsing text.
 */

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const

export type LogLevel = (typeof LOG_LEVELS)[number]

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
}

export function levelRank(level: LogLevel): number {
  return LEVEL_RANK[level]
}

/** True when `level` is at least as severe as `threshold`. */
export function meetsLevel(level: LogLevel, threshold: LogLevel): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK[threshold]
}

export interface LogRecord {
  /** Epoch milliseconds. */
  time: number
  level: LogLevel
  /** Short subsystem name, e.g. `tray`, `qqmusic`, `renderer:search`. */
  scope: string
  /** The line itself, already redacted. */
  message: string
  /** Optional structured context, already redacted. */
  detail?: unknown
}

/** Zero-padded, so a log file sorts correctly and aligns in a terminal. */
function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0')
}

/**
 * `2026-12-02 13:51:07.284` in local time.
 *
 * Local, not UTC: the person reading the crash window is the person whose clock
 * the numbers must match.
 */
export function formatTimestamp(time: number): string {
  const date = new Date(time)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

/** `13:51:07.284`, for the window's header where the day is already known. */
export function formatClock(time: number): string {
  const date = new Date(time)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

function renderDetail(detail: unknown): string {
  try {
    const json = JSON.stringify(detail)
    return json === undefined ? '' : ` ${json}`
  }
  catch {
    // A cyclic or otherwise unserialisable detail must not cost us the line.
    return ' [detail unavailable]'
  }
}

/** One file line: `<timestamp> <LEVEL> <scope> <message> <detail json>`. */
export function formatRecord(record: LogRecord): string {
  const level = record.level.toUpperCase().padEnd(5)
  const detail = record.detail === undefined ? '' : renderDetail(record.detail)
  return `${formatTimestamp(record.time)} ${level} ${record.scope} ${record.message}${detail}`
}
