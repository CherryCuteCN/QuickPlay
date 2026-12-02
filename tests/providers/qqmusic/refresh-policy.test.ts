/**
 * When the account is re-read, and when that is a real trip upstream.
 *
 * The settings row is driven by exactly two gestures: entering the page and
 * pressing refresh. Both mean "show me the current state", so both must bypass
 * the client's cache — otherwise leaving the page and coming back (which is how a
 * listener refreshes it without the button) would redraw a ten-minute-old answer
 * and look broken.
 *
 * There is deliberately no timer: this is a settings pane, not a dashboard, and a
 * plan changes at most once a day. These tests pin that too, so a future change
 * cannot quietly reintroduce a polling loop.
 */

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { QQMusicClient } from '../../../packages/providers/src/qqmusic/client'

const ROOT = join(__dirname, '../../..')

/** Counts upstream calls and answers with a super-member payload. */
function countingClient() {
  let requests = 0
  const fetchImpl = (async () => {
    requests += 1
    return new Response(JSON.stringify({
      req_0: { code: 0, data: { HugeVip: 1, HugeVipEnd: '2030-01-01', HugeAutoPay: 1 } },
    }), { status: 200 })
  }) as unknown as typeof fetch

  const client = new QQMusicClient({
    credential: { uin: '1', musickey: 'k' },
    timeoutMs: 5000,
    fetchImpl,
  })
  return { client, requests: () => requests }
}

describe('the settings row forces a fresh lookup', () => {
  it('re-asks upstream even when the cache would answer', async () => {
    // Standing in for "enter the page": the row calls `refreshStatus`, which the
    // client serves only through `getAccount(true)`.
    const { client, requests } = countingClient()

    await client.getAccount(true)
    await client.getAccount(true)

    expect(requests()).toBe(2)
  })

  it('proves the cache would otherwise have answered', async () => {
    // Same two calls without the flag: this is what playback wants, and what the
    // settings row must not get.
    const { client, requests } = countingClient()

    await client.getAccount()
    await client.getAccount()

    expect(requests()).toBe(1)
  })
})

describe('no polling', () => {
  it('the providers page schedules no interval', () => {
    // A timer would spend two requests every tick to cover a renewal that happens
    // at most daily. Pinned by source inspection because a stray `setInterval`
    // is otherwise invisible until it shows up in a network log.
    const source = readFileSync(join(ROOT, 'app/components/ProviderAccounts.vue'), 'utf8')
    expect(source).not.toMatch(/setInterval/)
    expect(source).not.toMatch(/visibilitychange/)
  })

  it('re-reads on mount, which is what returning to the page triggers', () => {
    // The route is a page component under the settings layout, so navigating away
    // unmounts it and navigating back mounts it again.
    const source = readFileSync(join(ROOT, 'app/components/ProviderAccounts.vue'), 'utf8')
    const mounted = /onMounted\(async \(\) => \{([\s\S]*?)\n\}\)/.exec(source)
    expect(mounted).not.toBeNull()
    expect(mounted![1]).toMatch(/refreshStatus\(\)/)
  })
})
