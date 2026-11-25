/**
 * The signed-in account's plan.
 *
 * Which tiers QQ will serve depends on the listener's subscription, so the
 * quality menu cannot be built without knowing it. The payload shape has drifted
 * across login types (2 = QQ connect, 1 = WeChat, 6 = mobile), which is why the
 * parsing lives in `../membership` and this module only does the request.
 */

import { cgi, type QQRequestContext } from '../http'
import type { Membership } from '../../music/membership'
import { membershipFromUserInfo } from '../membership'
import { asObject } from '../util'

/**
 * The plan behind the current credential, `free` when signed out.
 *
 * Never throws: a plan lookup that fails must degrade to the guest tier rather
 * than break playback, and the vkey probe still tells us what really streams.
 */
export async function getAccountMembership(ctx: QQRequestContext): Promise<Membership> {
  if (!ctx.credential?.uin || !ctx.credential.musickey)
    return 'free'
  try {
    const data = await cgi(ctx, {
      module: 'music.UserInfo.userInfoServer',
      method: 'GetLoginUserInfo',
      param: {},
    })
    return membershipFromUserInfo(asObject(data))
  }
  catch {
    return 'free'
  }
}
