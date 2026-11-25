/**
 * The account lookup's cache, and how a forced refresh gets past it.
 *
 * Two different windows matter here and they used to be conflated:
 *
 * - Playback and the quality menu read the plan often, so `QQMusicClient` keeps
 *   it for minutes. That cache only works if one client is reused — an earlier
 *   version built a new one per status call, so the cache never hit and every
 *   settings visit paid for two upstream requests.
 * - The settings row is the opposite case: a listener renews or cancels and
 *   expects the row to follow, so it needs a way to say "ask again anyway".
 */

import { describe, expect, it } from 'vitest'
import { QQMusicClient } from '../../../packages/providers/src/qqmusic/client'

const CREDENTIAL = { uin: '123456', musickey: 'key' }

/** Counts requests and answers with a super-member payload. */
function countingClient(options: { yearly?: boolean } = {}) {
  let requests = 0
  const fetchImpl = (async () => {
    requests += 1
    return new Response(JSON.stringify({
      req_0: {
        code: 0,
        data: {
          HugeVip: 1,
          HugeVipEnd: '2030-01-01',
          HugeAutoPay: 1,
          HugeYearFlag: options.yearly ? 1 : 0,
        },
      },
    }), { status: 200 })
  }) as unknown as typeof fetch

  const client = new QQMusicClient({ credential: CREDENTIAL, timeoutMs: 5000, fetchImpl })
  return { client, requests: () => requests }
}

describe('account cache', () => {
  it('answers a second call from memory inside the window', async () => {
    const { client, requests } = countingClient()

    const first = await client.getAccount()
    const second = await client.getAccount()

    expect(second).toEqual(first)
    expect(requests()).toBe(1)
  })

  it('goes upstream again when asked to refresh', async () => {
    // This is what the settings row calls after a renewal, so the cache must not
    // swallow it.
    const { client, requests } = countingClient()

    await client.getAccount()
    await client.getAccount(true)

    expect(requests()).toBe(2)
  })

  it('drops the cached plan when the account changes', async () => {
    // A different listener must never inherit the previous one's tier.
    const { client, requests } = countingClient()

    await client.getAccount()
    client.setCredential({ uin: '999999', musickey: 'other' })
    await client.getAccount()

    expect(requests()).toBe(2)
  })

  it('keeps the cache when the same account is set again', async () => {
    // A refreshed key for the same account describes the same plan, so paying
    // for a second lookup would be waste.
    const { client, requests } = countingClient()

    await client.getAccount()
    client.setCredential({ uin: CREDENTIAL.uin, musickey: 'rotated' })
    await client.getAccount()

    expect(requests()).toBe(1)
  })
})

describe('account cache: the answer itself', () => {
  it('reports what the payload says, not what the caller hoped', async () => {
    const monthly = countingClient()
    expect((await monthly.client.getAccount()).renewPeriod).toBe('month')

    const yearly = countingClient({ yearly: true })
    expect((await yearly.client.getAccount()).renewPeriod).toBe('year')
  })

  it('is free when signed out, without a request', async () => {
    const { client, requests } = countingClient()
    client.setCredential(null)

    await expect(client.getAccount()).resolves.toEqual({
      membership: 'free',
      expiresAt: null,
      autoRenew: null,
      renewPeriod: null,
    })
    expect(requests()).toBe(0)
  })
})
