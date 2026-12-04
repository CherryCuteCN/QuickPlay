/**
 * Development-only diagnostic: dump the raw VIP payloads QQ returns.
 *
 * The renewal flag is the one fact that cannot be sourced from a public spec.
 * Every candidate name (`iAutoPay`, `autopay`, `autoRenew`, …) is a guess from
 * community reverse-engineering, and guessing wrong would tell a listener their
 * subscription will lapse when it actually renews. So instead of adding more
 * guesses, this dumps the real payloads once and the mapping is read off them.
 *
 * It runs *inside the app*, not as a standalone script, for one reason: the
 * saved credential is encrypted with `safeStorage`, whose key belongs to the
 * app's own identity. A separate process cannot decrypt it. Enable it with
 * `pnpm electron:diag`, which boots the app with `--diag-account`; it writes
 * `.data/diag/account-payload.json` and exits without opening a window.
 *
 * The payload contains the account's uin, so the file is private: `.data` is
 * gitignored and this code is not part of the packaged files.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { readProviderAccountDiagnostic } from '../modules/providers/index.js'

/** How to ask the app to run this instead of booting normally. */
export const DIAG_ACCOUNT_ARGUMENT = '--diag-account'

export async function runAccountDiagnostic(): Promise<void> {
  await app.whenReady()
  const results = await readProviderAccountDiagnostic()
  if (!results) {
    write('Not signed in: sign in through Settings > Providers, then run this again.\n')
    app.exit(1)
    return
  }

  const out = join(app.getAppPath(), '.data', 'diag', 'account-payload.json')
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, JSON.stringify(results, null, 2), 'utf8')

  for (const [label, value] of Object.entries(results))
    write(`${label}: ${summarize(value)}\n`)
  write(`\nFull payload written to ${out}\n`)
  app.exit(0)
}

/** Stdout from a windowless app still has to reach the terminal running it. */
function write(text: string): void {
  process.stdout.write(text)
}

/** Key paths only, so the summary is short and reveals no personal values. */
function summarize(value: unknown): string {
  if (value && typeof value === 'object' && 'error' in value)
    return `ERROR ${String((value as { error: unknown }).error)}`
  const paths: string[] = []
  walk(value, '', paths, 0)
  return paths.join(', ') || '(empty)'
}

function walk(value: unknown, prefix: string, out: string[], depth: number): void {
  if (out.length > 80 || depth > 4)
    return
  if (!value || typeof value !== 'object')
    return
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key
    out.push(path)
    walk(child, path, out, depth + 1)
  }
}
