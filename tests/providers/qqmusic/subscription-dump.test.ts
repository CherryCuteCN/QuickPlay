import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { QQRequestContext } from '../../../packages/providers/src/qqmusic/http'
import { getAccountSubscription } from '../../../packages/providers/src/qqmusic/api/user'
import { subscriptionFromVipInfo } from '../../../packages/providers/src/qqmusic/membership'

/**
 * Runs the account lookup against the payloads dumped from a real signed-in
 * account, so the answer the settings row shows is pinned to data rather than to
 * an interpretation of field names.
 *
 * Skipped when no dump exists, so the suite stays runnable on a fresh checkout.
 * Generate it with `pnpm electron:diag`.
 */
describe('dumped account payload', () => {
  it.skipIf(!exists())('produces the answer the settings row shows', async () => {
    const raw = JSON.parse(readFileSync('.data/diag/account-payload.json', 'utf8'))
    const { context, calls } = replayingContext([raw.vipQuery, raw.vipLoginBase])

    // `0` as "now" keeps this free of clock dependence: the fixture's dates run
    // into 2027, so nothing has lapsed.
    const subscription = await getAccountSubscription(context, 0)

    // The account is a super member (超级会员) — its own end date, not the
    // diamond's later one.
    expect(subscription.membership).toBe('svip')
    expect(new Date(subscription.expiresAt!).getFullYear()).toBe(2027)
    expect(subscription.autoRenew).toBe(true)
    // The super membership carries `HugeYearFlag: 0`, i.e. a monthly contract.
    // This is the assertion that would have caught the earlier bug: the payload
    // also says `purchaseMonth: "3"`, and reading that as a cycle claimed 连续包季.
    expect(subscription.renewPeriod).toBe('month')
    // One endpoint is enough now that the annual flag carries the cycle.
    expect(calls).toEqual(['SRFVipQuery_V2'])
  })

  it.skipIf(!exists())('exposes the purchase-month trap in the real payload', () => {
    const raw = JSON.parse(readFileSync('.data/diag/account-payload.json', 'utf8'))
    const legacy = raw.vipLoginBase as { identity: { purchaseMonth?: string } }

    // Both facts are true at once, and only one of them is the billing cycle:
    // the listener bought 3 months in one purchase, but holds 406 days of
    // diamond time because purchases stack toward a year.
    expect(legacy.identity.purchaseMonth).toBe('3')
    expect(subscriptionFromVipInfo(raw.vipLoginBase, 0).renewPeriod).not.toBe('quarter')
  })

  it.skipIf(!exists())('reads each plan\'s own annual flag', () => {
    const raw = JSON.parse(readFileSync('.data/diag/account-payload.json', 'utf8'))
    const info = Object.values((raw.vipQuery as { infoMap: Record<string, Record<string, unknown>> }).infoMap)[0]!
    const legacy = (raw.vipLoginBase as { identity: Record<string, unknown> }).identity

    // The two plans disagree on real data: the diamond is yearly while the super
    // membership is monthly. A single global flag would mislabel one of them.
    // The spellings differ per endpoint, which is why the parser normalizes them.
    expect(info.iYearFlag).toBe(1)
    expect(legacy.yearflag).toBe(1)
    expect(info.HugeYearFlag).toBe(0)
    expect(legacy.HugeYearFlag).toBe(0)
  })
})

function exists(): boolean {
  try {
    readFileSync('.data/diag/account-payload.json')
    return true
  }
  catch {
    return false
  }
}

/** Serves the dumped answers in order, recording which methods were asked. */
function replayingContext(payloads: unknown[]): { context: QQRequestContext, calls: string[] } {
  const calls: string[] = []
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { req_0: { method: string } }
    calls.push(body.req_0.method)
    const payload = payloads[Math.min(calls.length - 1, payloads.length - 1)]
    return new Response(JSON.stringify({ req_0: { code: 0, data: payload } }), { status: 200 })
  }) as unknown as typeof fetch

  return {
    calls,
    context: { credential: { uin: '123456', musickey: 'key' }, timeoutMs: 5000, fetchImpl },
  }
}
