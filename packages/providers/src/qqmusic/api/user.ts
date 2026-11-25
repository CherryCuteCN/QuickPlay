/**
 * The signed-in account's plan.
 *
 * Which tiers QQ will serve depends on the listener's subscription, so the
 * quality menu cannot be built without knowing it.
 *
 * The plan does **not** live in the login profile. `music.UserInfo.userInfoServer
 * / GetLoginUserInfo` answers only the display name and avatar — it carries no
 * membership field at all, which is why reading a plan out of it always yielded
 * `free`, super members included. The endpoint that actually reports a
 * subscription is `VipLogin.VipLoginInter / vip_login_base`, and its field names
 * are crossed: `identity.HugeVip` is the super-member flag while the top-level
 * `svip` is the luxury green diamond (see `../membership`).
 *
 * The payload shape has drifted across login types (2 = QQ connect, 1 = WeChat,
 * 6 = mobile), so the parsing lives in `../membership` and this module only does
 * the request.
 */

import { cgi, type QQRequestContext } from '../http'
import type { Membership } from '../../music/membership'
import { membershipFromVipInfo } from '../membership'
import { asObject } from '../util'

/**
 * The plan behind the current credential, as reported upstream.
 *
 * Throws when the lookup fails, so callers that cache the answer can tell a
 * transient failure apart from a genuinely free account. Prefer
 * {@link getAccountMembership} unless you handle that distinction.
 */
export async function fetchAccountMembership(ctx: QQRequestContext): Promise<Membership> {
  if (!ctx.credential?.uin || !ctx.credential.musickey)
    return 'free'
  // The web flavor of the request is what carries the identity block; the
  // client `comm` answers with an empty identity for some login types.
  const data = await cgi(
    ctx,
    {
      module: 'VipLogin.VipLoginInter',
      method: 'vip_login_base',
      param: {},
    },
    { platform: 'web' },
  )
  return membershipFromVipInfo(asObject(data))
}

/**
 * The plan behind the current credential, `free` when signed out or when the
 * lookup fails.
 *
 * Never throws: a plan lookup that fails must degrade to the guest tier rather
 * than break playback, and the vkey probe still tells us what really streams.
 */
export async function getAccountMembership(ctx: QQRequestContext): Promise<Membership> {
  try {
    return await fetchAccountMembership(ctx)
  }
  catch {
    return 'free'
  }
}
