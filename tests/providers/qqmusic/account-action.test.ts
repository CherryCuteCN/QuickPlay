/**
 * The `account` action is the provider-neutral way to ask "what plan is signed
 * in, when does it end, and does it renew".
 *
 * It exists separately from `qualities` because it answers about the account
 * rather than one song: the settings page asks it once. These tests pin that it
 * travels through `createMusicApi` and that a failed lookup degrades to the
 * guest answer instead of throwing at the UI.
 */

import { describe, expect, it } from 'vitest'
import { createQQMusicSource } from '../../../packages/providers/src/qqmusic/source'
import type { QQMusicClient } from '../../../packages/providers/src/qqmusic/client'
import type { AccountSubscription } from '../../../packages/providers/src/music/account'

function client(getAccount: () => Promise<AccountSubscription>): QQMusicClient {
  return { getAccount } as unknown as QQMusicClient
}

describe('source account action', () => {
  it('carries the provider id with the subscription', async () => {
    const at = Date.parse('2030-01-01T00:00:00Z')
    const source = createQQMusicSource(client(async () => ({ membership: 'svip', expiresAt: at, autoRenew: true, renewPeriod: 'month' })))

    await expect(source.account()).resolves.toEqual({
      provider: 'qqmusic',
      membership: 'svip',
      expiresAt: at,
      autoRenew: true,
      renewPeriod: 'month',
    })
  })

  it('degrades to the guest answer when the lookup throws', async () => {
    const source = createQQMusicSource(client(async () => {
      throw new Error('upstream down')
    }))

    await expect(source.account()).resolves.toEqual({
      provider: 'qqmusic',
      membership: 'free',
      expiresAt: null,
      autoRenew: null,
      renewPeriod: null,
    })
  })
})
