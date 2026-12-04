import { FREE_SUBSCRIPTION, type AccountSubscription } from '../../packages/providers/src/music/account'
import { count, idOf, text } from './catalog'
import { NeteaseApiError, record, type NeteaseRequest, type Payload } from './http'

export interface NeteaseProfile {
  id: string
  nickname: string | null
  subscription: AccountSubscription
}

function vipMembership(value: unknown): AccountSubscription['membership'] {
  if (value === 11 || value === 110)
    return 'svip'
  return value === 10 || value === 100 ? 'vip' : 'free'
}

function subscription(payload: Payload, fallback: unknown, now: number): AccountSubscription {
  const data = record(payload.data)
  const standard = record(data.musicPackage ?? data.associator ?? data.redVipDynamic)
  const premium = record(data.redplus ?? data.blackVipDynamic)
  const expires = (value: unknown) => count(value) || null
  const standardExpiry = expires(standard.expireTime)
  const premiumExpiry = expires(premium.expireTime)
  const reported = vipMembership(data.vipType ?? fallback)
  const activePremium = premiumExpiry !== null && premiumExpiry > now
  const activeStandard = standardExpiry !== null && standardExpiry > now
  const reportedPremium = reported === 'svip' && premiumExpiry === null
  const membership = activePremium || reportedPremium ? 'svip' : activeStandard ? 'vip' : reported
  if (membership === 'free')
    return FREE_SUBSCRIPTION
  const info = membership === 'svip' ? premium : standard
  const expiresAt = expires(info.expireTime)
  if (expiresAt !== null && expiresAt <= now)
    return FREE_SUBSCRIPTION
  return {
    membership,
    expiresAt,
    autoRenew: typeof info.autoRenew === 'boolean' ? info.autoRenew : null,
    renewPeriod: null,
  }
}

export async function getNeteaseProfile(request: NeteaseRequest, now = Date.now()): Promise<NeteaseProfile | null> {
  try {
    const login = record((await request('w/nuser/account/get', {})).profile)
    const id = idOf(login.userId ?? login.id)
    if (!id || id === '0')
      return null
    const payload = await request('nuser/account/get', {})
    const account = record(payload.account)
    const profile = record(payload.profile)
    const profileId = idOf(profile.userId ?? profile.id)
    const accountId = idOf(account.id)
    if (!Object.keys(profile).length || (accountId || profileId) !== id || (profileId && profileId !== id) || account.anonimousUser === true)
      return null

    const vip = await request('music-vip-membership/client/vip/info', { userId: id })
      .catch(() => request('music-vip-membership/front/vip/info', { userId: id }))
      .catch(() => ({}))
    return {
      id,
      nickname: text(profile.nickname ?? login.nickname),
      subscription: subscription(vip, account.vipType ?? profile.vipType ?? login.vipType, now),
    }
  }
  catch (error) {
    if (error instanceof NeteaseApiError && [301, 401, 403].includes(error.code))
      return null
    throw error
  }
}
