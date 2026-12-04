import type { QualityTier } from '../../packages/providers/src/music/quality'

export const NETEASE_QUALITY_TIERS = [
  { id: 'sky', quality: 'atmos', label: '沉浸环绕声', bitrateKbps: null, format: null, membership: 'svip' },
  { id: 'jymaster', quality: 'master', label: '超清母带', bitrateKbps: null, format: 'flac', membership: 'svip' },
  { id: 'hires', quality: 'hires', label: 'Hi-Res', bitrateKbps: null, format: 'flac', membership: 'vip' },
  { id: 'lossless', quality: 'lossless', label: '无损', bitrateKbps: null, format: 'flac', membership: 'vip' },
  { id: 'exhigh', quality: 'high', label: '极高', bitrateKbps: 320, format: null, membership: 'free' },
  { id: 'standard', quality: 'standard', label: '标准', bitrateKbps: 128, format: null, membership: 'free' },
] as const satisfies readonly QualityTier[]
