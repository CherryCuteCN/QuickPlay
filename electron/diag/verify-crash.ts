/**
 * Verifies the crash path end to end, in the real app process.
 *
 * Not part of the unit suite: what this checks is what a *process* does when it
 * fails — write a redacted log, persist the report, and ask the OS to show the
 * error — and none of that can be observed from Node alone.
 *
 * Enable it with `pnpm electron:verify-crash`, which boots the app with
 * `--verify-crash`; the app runs this instead of installing the tray and windows
 * and exits 0 on success, 2 on a failed assertion.
 *
 * The native error box is substituted with a recorder: `showErrorBox` is modal
 * and would block the run forever, and what needs checking is that it is *asked
 * for* with the right text, not how the OS paints it.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import { watchRendererErrors, suppressFatalExit } from '../modules/crash/main.js'
import { installLogFile, logFilePath, logger } from '../modules/log/index.js'

/** How to ask the app to run this instead of booting normally. */
export const VERIFY_CRASH_ARGUMENT = '--verify-crash'

const SECRET = 'VERIFY-SECRET-qm-keyst-0123456789ABCDEF'
const STEP_TIMEOUT_MS = 15_000

function step(message: string): void {
  process.stdout.write(`step: ${message}\n`)
}

function fail(reason: string): void {
  process.stderr.write(`\nFAIL: ${reason}\n`)
  app.emit('before-quit')
  app.exit(2)
}

async function waitFor(predicate: () => boolean, label: string): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > STEP_TIMEOUT_MS)
      return Promise.reject(new Error(`timed out waiting for ${label}`))
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

export async function runCrashVerification(): Promise<void> {
  const file = installLogFile()
  if (!file)
    return fail('the log file could not be opened')

  // Record what would have been shown instead of showing it: a real error box is
  // modal and would block this check indefinitely.
  const boxes: { title: string, content: string }[] = []
  dialog.showErrorBox = (title: string, content: string) => {
    boxes.push({ title, content })
  }

  // A line carrying every shape the redactor must catch.
  logger('verify').error(
    `login failed, GET https://u.y.qq.com/x?qm_keyst=${SECRET}&uin=13812345678 cookie: qm_keyst=${SECRET}`,
    { musickey: SECRET, safe: 'kept' },
  )
  step('log written')

  // A renderer failure, through the same listener every app window installs.
  const probe = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  watchRendererErrors(probe.webContents, 'probe')
  probe.webContents.once('did-finish-load', () => {
    void probe.webContents.executeJavaScript('console.error("probe renderer boom")')
  })
  await probe.loadURL('data:text/html,<title>probe</title>')

  await waitFor(() => boxes.length > 0, 'the error box to be requested')
  const box = boxes[0]
  if (!box.content.includes('probe renderer boom'))
    return fail(`the error box did not carry the failure; content was: ${box.content.slice(0, 200)}`)
  if (!box.content.includes('logs'))
    return fail(`the error box did not point at the log; content was: ${box.content.slice(0, 200)}`)
  step(`error box requested: ${JSON.stringify(box.title)}`)

  // --- what reached disk ----------------------------------------------------
  const log = readFileSync(file, 'utf8')
  if (log.includes(SECRET))
    return fail('the secret survived redaction in the log file')
  if (log.includes('13812345678'))
    return fail('the phone number survived redaction in the log file')
  if (!log.includes('[redacted]'))
    return fail('the log file has no [redacted] marker')
  step('log file is redacted')

  const reportFile = join(app.getPath('userData'), 'logs', 'last-crash.json')
  const persisted = JSON.parse(readFileSync(reportFile, 'utf8')) as { summary: string, log: string[], fatal: boolean }
  if (!persisted.summary.includes('probe renderer boom'))
    return fail(`last-crash.json has the wrong summary: ${persisted.summary}`)
  if (persisted.log.some(line => line.includes(SECRET)))
    return fail('the persisted report leaked the secret')
  step('last-crash.json written and redacted')

  // --- a fatal failure must also be reported --------------------------------
  suppressFatalExit()
  const before = boxes.length
  process.emit('uncaughtException', new Error('synthetic fatal verification failure'))
  await waitFor(() => boxes.length > before, 'the fatal error box to be requested')
  step('fatal failure reported with a native box')

  process.stdout.write(`\nPASS: crash path verified (log: ${logFilePath()})\n`)
  // `app.exit` skips `before-quit`, so the teardown guard is set by hand or the
  // GPU process being killed on the way out reports a fake crash.
  app.emit('before-quit')
  app.exit(0)
}
