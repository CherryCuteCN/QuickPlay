// Safe to import from the renderer and sandboxed preload.
import type { QualityTier } from './music/quality'
import type { Provider } from './provider'
import { netease } from '../../../sources/netease/manifest'
import { qqmusic } from '../../../sources/qqmusic/manifest'

export type { Provider, ProviderLocale, ProviderManifest, ProviderTranslation } from './provider'

const registered = [qqmusic, netease] as const

export type ProviderId = (typeof registered)[number]['id']
export type ProviderIconPath = (typeof registered)[number]['icon']
type RegisteredProvider = Provider & { readonly id: ProviderId, readonly icon: ProviderIconPath }
export const defaultProviderId = qqmusic.id
export const providers: readonly RegisteredProvider[] = registered
export const providerIds: readonly ProviderId[] = providers.map(provider => provider.id)
export const providerQualityTiers: Readonly<Record<string, readonly QualityTier[]>> = Object.fromEntries(
  providers.map(provider => [provider.id, provider.qualityTiers]),
)

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && getProvider(value) !== undefined
}

export function getProvider(id: string): RegisteredProvider | undefined {
  return providers.find(provider => provider.id === id)
}

export function mapProviders<T>(select: (provider: RegisteredProvider) => T): Record<ProviderId, T> {
  return Object.fromEntries(providers.map(provider => [provider.id, select(provider)])) as Record<ProviderId, T>
}

export function providerMessages(locale: string) {
  const language = locale === 'zh-CN' ? 'zh-CN' : 'en'

  return {
    musicProviders: mapProviders(provider => provider.translations[language]),
  }
}
