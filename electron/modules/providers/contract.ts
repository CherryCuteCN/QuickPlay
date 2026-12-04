import { providers, type Provider } from '@quickplay/providers/registry'

export function providerChannels(provider: Pick<Provider, 'id' | 'refreshStatusChannel'>) {
  const prefix = `quickplay:${provider.id}:`
  return {
    cachedStatus: `${prefix}cached-status`,
    refreshStatus: prefix + (provider.refreshStatusChannel ?? 'refresh-status'),
    start: `${prefix}start`,
    poll: `${prefix}poll`,
    cancel: `${prefix}cancel`,
    revoke: `${prefix}revoke`,
    qualities: `${prefix}qualities`,
    highlight: `${prefix}highlight`,
    play: `${prefix}play`,
  }
}

export const providerOnboardingChannels = providers.flatMap((provider) => {
  const { cachedStatus, refreshStatus, start, poll, cancel, revoke } = providerChannels(provider)
  return [cachedStatus, refreshStatus, start, poll, cancel, revoke]
})
