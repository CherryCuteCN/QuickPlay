/**
 * The text a reader pastes into a bug report.
 *
 * The window copies exactly this string, so it has to stand on its own: the
 * versions and the failure on top, the log tail under it, and nothing that
 * depends on the window still being open to interpret.
 */

import { describe, expect, it } from 'vitest'
import { formatCrashReport, sanitizeCrashText, type CrashReport } from '../../packages/log/src/crash'

function report(overrides: Partial<CrashReport> = {}): CrashReport {
  return {
    id: '3f9a1c2b-0000-4000-8000-000000000000',
    time: Date.UTC(2026, 11, 2, 5, 51, 7, 284),
    source: 'main',
    fatal: true,
    exitCode: 1,
    summary: 'TypeError: cannot read properties of undefined',
    detail: 'TypeError: cannot read properties of undefined\n    at boot (main.ts:42:7)',
    log: ['2026-12-02 13:51:07.100 INFO  app QuickPlay started', '2026-12-02 13:51:07.200 ERROR crash main failed'],
    environment: {
      app: '0.1.0',
      electron: '45.4.1',
      chrome: '140.0.0.0',
      node: '24.19.0',
      platform: 'darwin arm64',
    },
    logFile: '/Users/x/Library/Application Support/QuickPlay/logs/quickplay.log',
    ...overrides,
  }
}

describe('formatCrashReport', () => {
  it('puts versions, platform and the failure before the log', () => {
    const text = formatCrashReport(report())
    expect(text).toContain('QuickPlay 0.1.0')
    expect(text).toContain('Electron 45.4.1')
    expect(text).toContain('Platform darwin arm64')

    const summaryIndex = text.indexOf('TypeError')
    const logIndex = text.indexOf('INFO  app QuickPlay started')
    expect(summaryIndex).toBeGreaterThan(-1)
    expect(logIndex).toBeGreaterThan(summaryIndex)
  })

  it('includes the stack when there is one', () => {
    expect(formatCrashReport(report())).toContain('at boot (main.ts:42:7)')
  })

  it('says so when there is no log rather than leaving a blank section', () => {
    const text = formatCrashReport(report({ log: [] }))
    expect(text).toContain('No log records available')
  })

  it('omits the log file line when no file could be opened', () => {
    const text = formatCrashReport(report({ logFile: null }))
    expect(text).not.toContain('Log file')
  })

  it('omits the detail section when the failure has no stack', () => {
    const text = formatCrashReport(report({ detail: null }))
    expect(text.split('──── Error ────')[1]?.split('──── Log ────')[0]?.trim())
      .toBe('TypeError: cannot read properties of undefined')
  })
})

describe('sanitizeCrashText', () => {
  it('redacts a credential quoted by an exception message', () => {
    const text = sanitizeCrashText('GET https://u.y.qq.com/x?qm_keyst=SECRETKEY failed')
    expect(text).not.toContain('SECRETKEY')
    expect(text).toContain('[redacted]')
  })

  it('redacts an e-mail and a phone number in a stack', () => {
    const text = sanitizeCrashText('at login (user a@b.com, 13812345678)')
    expect(text).not.toContain('a@b.com')
    expect(text).not.toContain('13812345678')
  })

  it('returns null for an absent value rather than an empty string', () => {
    expect(sanitizeCrashText(null)).toBeNull()
    expect(sanitizeCrashText('')).toBeNull()
  })

  it('bounds a stack that quotes a whole response body', () => {
    const text = sanitizeCrashText('at handler (request failed) '.repeat(800))
    expect(text?.length).toBeLessThan(9_000)
    expect(text).toContain('truncated')
  })
})
