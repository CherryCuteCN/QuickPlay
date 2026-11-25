/**
 * The plan lookup has to ask the endpoint that actually reports a plan.
 *
 * This is the regression that made every super member read as `free`: the
 * account profile endpoint (`music.UserInfo.userInfoServer / GetLoginUserInfo`)
 * carries only the display name and avatar, so parsing a plan out of it can
 * never succeed. The subscription lives behind
 * `VipLogin.VipLoginInter / vip_login_base`, and its field names are crossed —
 * `identity.HugeVip` is the super membership while the top-level `svip` is the
 * luxury green diamond. Both halves are pinned here.
 */

import { describe, expect, it } from 'vitest'
import { getAccountMembership } from '../../../packages/providers/src/qqmusic/api/user'
import type { QQRequestContext } from '../../../packages/providers/src/qqmusic/http'

interface Captured {
  body: {
    comm: Record<string, unknown>
    req_0: { module: string, method: string, param: Record<string, unknown> }
  }
}

const CREDENTIAL = { uin: '123456', musickey: 'key' }

function context(payload: unknown) {
  const captured: Captured[] = []
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    captured.push({ body: JSON.parse(String(init.body)) as Captured['body'] })
    return new Response(JSON.stringify(payload), { status: 200 })
  }) as unknown as typeof fetch
  const ctx: QQRequestContext = { credential: CREDENTIAL, timeoutMs: 5000, fetchImpl }
  return { captured, ctx }
}

/** The envelope `musicu.fcg` wraps a module answer in. */
function envelope(data: unknown): unknown {
  return { req_0: { code: 0, data } }
}

describe('getAccountMembership', () => {
  it('asks the VIP endpoint, not the login profile', async () => {
    const { captured, ctx } = context(envelope({ identity: { HugeVip: 1 } }))

    await getAccountMembership(ctx)

    // `GetLoginUserInfo` reports no plan at all; querying it is the bug.
    expect(captured[0]!.body.req_0.module).toBe('VipLogin.VipLoginInter')
    expect(captured[0]!.body.req_0.method).toBe('vip_login_base')
    expect(captured[0]!.body.req_0.module).not.toBe('music.UserInfo.userInfoServer')
    // The web flavor carries the identity block.
    expect(captured[0]!.body.comm.platform).toBe('web')
  })

  it('reports a super member from `identity.HugeVip`', async () => {
    const { ctx } = context(envelope({ identity: { HugeVip: 1, HugeVipEnd: '2030-01-01' } }))

    await expect(getAccountMembership(ctx)).resolves.toBe('svip')
  })

  it('reports a luxury green diamond from the top-level `svip`', async () => {
    const { ctx } = context(envelope({ svip: 1, send: '2030-01-01', identity: { HugeVip: 0 } }))

    await expect(getAccountMembership(ctx)).resolves.toBe('vip')
  })

  it('is free for an account without a plan', async () => {
    const { ctx } = context(envelope({ svip: 0, identity: { vip: 0, HugeVip: 0, level: 0 } }))

    await expect(getAccountMembership(ctx)).resolves.toBe('free')
  })

  it('degrades to free instead of throwing when the request fails', async () => {
    const fetchImpl = (async () => new Response('{}', { status: 500 })) as unknown as typeof fetch
    const ctx: QQRequestContext = { credential: CREDENTIAL, timeoutMs: 5000, fetchImpl }

    await expect(getAccountMembership(ctx)).resolves.toBe('free')
  })

  it('does not call upstream when signed out', async () => {
    const { captured, ctx } = context(envelope({ identity: { HugeVip: 1 } }))

    await expect(getAccountMembership({ ...ctx, credential: null })).resolves.toBe('free')
    expect(captured).toHaveLength(0)
  })
})
