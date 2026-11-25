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
import { musicuCall } from '@quickplay/providers'
import { savedCredential } from '../modules/providers/qqmusic/store.js'

/** How to ask the app to run this instead of booting normally. */
export const DIAG_ACCOUNT_ARGUMENT = '--diag-account'

interface Probe {
  label: string
  module: string
  method: string
  param: unknown
}

/**
 * Every endpoint known to carry plan information, plus the payment-centre one
 * that is the likeliest home of a recurring-billing contract.
 */
const PROBES: Probe[] = [
  { label: 'vipQuery', module: 'userInfo.VipQueryServer', method: 'SRFVipQuery_V2', param: { uin_list: [] } },
  { label: 'vipLoginBase', module: 'VipLogin.VipLoginInter', method: 'vip_login_base', param: {} },
  { label: 'chargeAccount', module: 'music.paycenterapi.LoginStateVerificationApi', method: 'GetChargeAccount', param: { appid: 'mlive' } },
  { label: 'vipIcon', module: 'music.lvz.VipIconUiShowSvr', method: 'GetVipIconUiV2', param: { PID: 3 } },
  { label: 'baseInfo', module: 'userInfo.BaseUserInfoServer', method: 'get_user_baseinfo_v2', param: { vec_uin: [] } },
  // The "my services" screen is where QQ lists auto-renew contracts, and a
  // contract has to name the channel it debits. Candidate module/method pairs
  // are probed because none of them is documented; a failing one is recorded
  // and ignored.
  { label: 'myService1', module: 'music.paycenterapi.MyServiceApi', method: 'GetMyService', param: {} },
  { label: 'myService2', module: 'music.paycenterapi.MyServiceApi', method: 'GetServiceList', param: {} },
  { label: 'myService3', module: 'music.vip.VipService', method: 'GetVipService', param: {} },
  { label: 'myService4', module: 'music.paycenterapi.LoginStateVerificationApi', method: 'GetServiceList', param: {} },
  { label: 'myService5', module: 'music.paycenterapi.MyServiceApi', method: 'GetUserService', param: {} },
]

export async function runAccountDiagnostic(): Promise<void> {
  await app.whenReady()
  const credential = savedCredential()
  if (!credential?.uin || !credential.musickey) {
    write('Not signed in: sign in through Settings > Providers, then run this again.\n')
    app.exit(1)
    return
  }

  const results: Record<string, unknown> = {}
  for (const probe of PROBES) {
    try {
      results[probe.label] = await musicuCall(
        { module: probe.module, method: probe.method, param: fillUin(probe.param, credential.uin) },
        { credential, commOverride: { platform: 'web' } },
      )
    }
    catch (error) {
      results[probe.label] = { error: error instanceof Error ? error.message : String(error) }
    }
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

/** The uin-list endpoints need the account's own id; others ignore the param. */
function fillUin(param: unknown, uin: string): unknown {
  if (!param || typeof param !== 'object')
    return param
  const record = { ...(param as Record<string, unknown>) }
  if (Array.isArray(record.uin_list))
    record.uin_list = [uin]
  if (Array.isArray(record.vec_uin))
    record.vec_uin = [uin]
  return record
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
