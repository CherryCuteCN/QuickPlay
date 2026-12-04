import { expect, it } from 'vitest'
import { providerIds, providerMessages, providers } from '@quickplay/providers/registry'

it('loads the same registered services with their own translations in both locales', () => {
  const english = providerMessages('en').musicProviders
  const chinese = providerMessages('zh-CN').musicProviders
  expect(Object.keys(english)).toEqual(providerIds)
  expect(Object.keys(chinese)).toEqual(providerIds)

  for (const provider of providers) {
    expect(english[provider.id].name).toBe(provider.name)
    expect(chinese[provider.id].account.qrAlt).toContain(chinese[provider.id].name)
    expect(Object.keys(chinese[provider.id].plans)).toEqual(['free', 'vip', 'svip'])
  }

  expect(chinese.qqmusic.plans.vip).toBe('绿钻')
  expect(chinese.netease.plans.vip).toBe('黑胶 VIP')
  expect(english.netease.masterUnavailable).toContain('{delivered}')
})
