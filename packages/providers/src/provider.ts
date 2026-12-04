import type { Membership } from './music/membership'
import type { QualityTier } from './music/quality'

export type ProviderLocale = 'en' | 'zh-CN'

export interface ProviderTranslation {
  readonly name: string
  readonly description?: string
  readonly libraryHint: string
  readonly plans: Readonly<Record<Membership, string>>
  readonly searchPlans?: Readonly<Partial<Record<Membership, string>>>
  readonly account: {
    readonly summary: string
    readonly scanned: string
    readonly dialogTitle: string
    readonly dialogHint: string
    readonly qrAlt: string
    readonly verificationRequired?: string
  }
  readonly masterUnavailable?: string
}

export interface ProviderManifest {
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly icon: `${string}/icon.${'svg' | 'png'}`
  readonly theme: 'neutral' | 'brand'
  readonly qualityTiers: readonly QualityTier[]
  readonly refreshStatusChannel?: string
  readonly signInStatus: 'cached' | 'refresh'
  readonly searchPlaylistDetails?: boolean
  readonly probeResolvedQuality: boolean
  readonly artworkOrigins: readonly string[]
  readonly mediaOrigins: readonly string[]
  readonly albumArtwork?: (id: string | undefined) => string | null
  readonly translations: Readonly<Record<ProviderLocale, ProviderTranslation>>
}

export type Provider = ProviderManifest

export function defineProviderManifest<const T extends Omit<ProviderManifest, 'name' | 'description'>>(
  manifest: T,
): T & Pick<ProviderManifest, 'name' | 'description'> {
  const { name, description } = manifest.translations.en
  return { ...manifest, name, description }
}
