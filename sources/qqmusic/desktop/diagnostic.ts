import { musicuCall } from '../http'
import type { QQMusicCredential } from '../credential'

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

export async function readAccountDiagnostic(credential: QQMusicCredential | null): Promise<Record<string, unknown> | null> {
  if (!credential?.uin || !credential.musickey)
    return null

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

  return results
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
