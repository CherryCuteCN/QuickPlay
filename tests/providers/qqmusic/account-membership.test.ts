/**
 * The account lookup has to ask the endpoints that actually report a plan and
 * its end date.
 *
 * This is the regression that made every super member read as `free`: the
 * account profile endpoint (`music.UserInfo.userInfoServer / GetLoginUserInfo`)
 * carries only the display name and avatar, so parsing a plan out of it can
 * never succeed. Two endpoints do report one, and both halves are pinned here:
 *
 * - `userInfo.VipQueryServer / SRFVipQuery_V2` is asked first because it is the
 *   only one that reports a renewal contract (`iAutoPay`).
 * - `VipLogin.VipLoginInter / vip_login_base` is the fallback, and the one whose
 *   end dates (`identity.HugeVipEnd`, `send`) are well documented. Its names are
 *   crossed — `identity.HugeVip` is the super membership while the top-level
 *   `svip` is the luxury green diamond.
 */

import { describe, expect, it } from 'vitest'
import { getAccountSubscription } from '../../../packages/providers/src/qqmusic/api/user'
import type { QQRequestContext } from '../../../packages/providers/src/qqmusic/http'

interface Captured {
  body: {
    comm: Record<string, unknown>
    req_0: { module: string, method: string, param: Record<string, unknown> }
  }
}

const CREDENTIAL = { uin: '123456', musickey: 'key' }

/** One upstream answer per call, in call order; the last one repeats. */
function context(payloads: unknown[]) {
  const captured: Captured[] = []
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const index = Math.min(captured.length, payloads.length - 1)
    captured.push({ body: JSON.parse(String(init.body)) as Captured['body'] })
    const payload = payloads[index]
    if (payload instanceof Response)
      return payload
    return new Response(JSON.stringify(payload), { status: 200 })
  }) as unknown as typeof fetch
  const ctx: QQRequestContext = { credential: CREDENTIAL, timeoutMs: 5000, fetchImpl }
  return { captured, ctx }
}

/** The envelope `musicu.fcg` wraps a module answer in. */
function envelope(data: unknown): unknown {
  return { req_0: { code: 0, data } }
}

describe('getAccountSubscription', () => {
  it('asks the VIP endpoints, not the login profile', async () => {
    const { captured, ctx } = context([envelope({ identity: { HugeVip: 1 } })])

    await getAccountSubscription(ctx)

    // `GetLoginUserInfo` reports no plan at all; querying it is the bug.
    const modules = captured.map(call => call.body.req_0.module)
    expect(modules[0]).toBe('userInfo.VipQueryServer')
    expect(modules).not.toContain('music.UserInfo.userInfoServer')
    // The web flavor carries the identity block.
    expect(captured[0]!.body.comm.platform).toBe('web')
  })

  it('falls back to vip_login_base when the modern query reports nothing', async () => {
    // The modern call answers, but with no plan — the legacy endpoint is what
    // holds the end date and the flags on many accounts.
    const { captured, ctx } = context([
      envelope({}),
      envelope({ identity: { HugeVip: 1, HugeVipEnd: '2030-01-01' } }),
    ])

    const subscription = await getAccountSubscription(ctx)

    expect(captured.map(call => call.body.req_0.method)).toEqual(['SRFVipQuery_V2', 'vip_login_base'])
    expect(subscription.membership).toBe('svip')
    expect(subscription.expiresAt).toBe(Date.parse('2030-01-01T23:59:59.999+08:00'))
  })

  it('reports a super member with its end date and renewal state', async () => {
    // The modern endpoint owns the renewal flag but (in this sample) no date;
    // the legacy one owns the date. Both halves are merged.
    const { ctx } = context([
      envelope({ HugeVip: 1, HugeAutoPay: 1 }),
      envelope({ identity: { HugeVip: 1, HugeVipEnd: '2030-01-01' } }),
    ])

    await expect(getAccountSubscription(ctx)).resolves.toEqual({
      membership: 'svip',
      expiresAt: Date.parse('2030-01-01T23:59:59.999+08:00'),
      autoRenew: true,
      // Both answers are silent about the period and the channel here: the
      // fixture carries neither a `purchaseMonth` nor a vendor name.
      renewPeriod: 'month',
    })
  })

  it('reports a luxury green diamond from the top-level `svip`', async () => {
    const { ctx } = context([envelope({ svip: 1, send: '2030-01-01', identity: { HugeVip: 0 } })])

    const subscription = await getAccountSubscription(ctx)

    expect(subscription.membership).toBe('vip')
    expect(subscription.expiresAt).toBe(Date.parse('2030-01-01T23:59:59.999+08:00'))
  })

  it('reads the cycle from the annual flag, not from `purchaseMonth`', async () => {
    // The bug this replaces: `purchaseMonth` is the month count of *one*
    // purchase. A real account reports `purchaseMonth: "3"` while holding 406
    // days of diamond time, because QQ lets purchases stack toward a year — so
    // reading it as a cycle labelled a yearly subscriber 连续包季. The annual
    // flag is the cycle.
    const { ctx } = context([
      envelope({ HugeVip: 1, HugeVipEnd: '2030-01-01', HugeAutoPay: 1, HugeYearFlag: 1, purchaseMonth: '3' }),
    ])

    await expect(getAccountSubscription(ctx)).resolves.toMatchObject({
      autoRenew: true,
      renewPeriod: 'year',
    })
  })

  it('reads a super membership without the annual flag as monthly', async () => {
    const { ctx } = context([
      envelope({ HugeVip: 1, HugeVipEnd: '2030-01-01', HugeAutoPay: 1, HugeYearFlag: 0 }),
    ])

    await expect(getAccountSubscription(ctx)).resolves.toMatchObject({ renewPeriod: 'month' })
  })

  it('needs only one endpoint, because the annual flag completes the answer', async () => {
    // No second round trip: the cycle no longer has to be borrowed from the
    // legacy payload.
    const { captured, ctx } = context([
      envelope({ HugeVip: 1, HugeVipEnd: '2030-01-01', HugeAutoPay: 1, HugeYearFlag: 1 }),
    ])

    const subscription = await getAccountSubscription(ctx)

    expect(captured).toHaveLength(1)
    expect(subscription.renewPeriod).toBe('year')
  })

  it('does not make a second request when the modern answer is already complete', async () => {
    // A non-renewing plan has no period to report, so its absence is not a gap.
    const { captured, ctx } = context([
      envelope({ HugeVip: 1, HugeVipEnd: '2030-01-01', HugeAutoPay: 0 }),
    ])

    const subscription = await getAccountSubscription(ctx)

    expect(captured).toHaveLength(1)
    expect(subscription.autoRenew).toBe(false)
  })

  it('reads the period only while a renewal contract is live', async () => {
    // A plan that no longer renews has no cycle to report: quoting one would
    // describe charges that are not going to happen.
    const { ctx } = context([
      envelope({ HugeVip: 1, HugeVipEnd: '2030-01-01', HugeAutoPay: 0, HugeYearFlag: 1 }),
    ])

    await expect(getAccountSubscription(ctx)).resolves.toMatchObject({
      autoRenew: false,
    })
  })

  it('leaves the renewal state unknown when the payload does not say', async () => {
    const { ctx } = context([envelope({ svip: 1, send: '2030-01-01' })])

    // A missing flag is "not disclosed", which must not read as "will lapse".
    await expect(getAccountSubscription(ctx)).resolves.toMatchObject({ autoRenew: null })
  })

  it('is free for an account without a plan', async () => {
    const { ctx } = context([envelope({ svip: 0, identity: { vip: 0, HugeVip: 0, level: 0 } })])

    await expect(getAccountSubscription(ctx)).resolves.toEqual({
      membership: 'free',
      expiresAt: null,
      autoRenew: null,
      renewPeriod: null,
    })
  })

  it('degrades to free instead of throwing when every request fails', async () => {
    const { ctx } = context([new Response('{}', { status: 500 })])

    await expect(getAccountSubscription(ctx)).resolves.toEqual({
      membership: 'free',
      expiresAt: null,
      autoRenew: null,
      renewPeriod: null,
    })
  })

  it('does not call upstream when signed out', async () => {
    const { captured, ctx } = context([envelope({ identity: { HugeVip: 1 } })])

    await expect(getAccountSubscription({ ...ctx, credential: null })).resolves.toMatchObject({ membership: 'free' })
    expect(captured).toHaveLength(0)
  })
})
