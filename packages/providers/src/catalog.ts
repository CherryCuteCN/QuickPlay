import type { Provider } from './provider'
import type { QualityTier } from './music/quality'
import { createQQMusicProvider } from './qqmusic'
import { NETEASE_QUALITY_TIERS } from './netease/tiers'
import { QUALITY_TIERS } from './qqmusic/types/play'

export const providers: readonly Provider[] = [createQQMusicProvider(), { id: 'netease', name: 'NetEase Cloud Music' }]

/**
 * The tiers each provider sells, for a settings screen that lists them.
 *
 * Platforms name their own tiers and gate them behind their own plans, so this
 * cannot be one global list: what QQ calls `SQ 无损` another service calls
 * `hires`, and the plan each costs differs too. The provider is the only thing
 * that knows, which is why the tiers travel with it.
 */
export const providerQualityTiers: Readonly<Record<string, readonly QualityTier[]>> = {
  qqmusic: QUALITY_TIERS,
  netease: NETEASE_QUALITY_TIERS,
}
