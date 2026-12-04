import { defineProviderManifest } from '../../packages/providers/src/provider'
import { QUALITY_TIERS } from './types/play'

export function albumArtwork(id: string | undefined): string | null {
  return id && /^[0-9A-Za-z]+$/.test(id)
    ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${id}.jpg`
    : null
}

export const qqmusic = defineProviderManifest({
  id: 'qqmusic',
  icon: 'qqmusic/icon.svg',
  theme: 'neutral',
  qualityTiers: QUALITY_TIERS,
  signInStatus: 'refresh',
  probeResolvedQuality: false,
  artworkOrigins: ['https://y.gtimg.cn', 'https://y.qq.com'],
  mediaOrigins: ['https://qqmusic.qq.com', 'https://*.qqmusic.qq.com', 'https://*.tc.qq.com'],
  albumArtwork,
  translations: {
    en: {
      name: 'QQ Music',
      description: 'QQ Music search, playback URLs, artist and playlist metadata (QR login supported).',
      libraryHint: 'Sign in to view “Liked” and “My playlists” from QQ Music.',
      plans: {
        free: 'Free',
        vip: 'VIP',
        svip: 'Super VIP',
      },
      account: {
        summary: 'Sign in using the QQ Music app',
        scanned: 'QR code scanned. Select Log in in the QQ Music app.',
        dialogTitle: 'Sign in to QQ Music',
        dialogHint: 'In the QQ Music app, open Me, then More in the upper-right corner, and select Scan.',
        qrAlt: 'QQ Music sign-in QR code',
      },
    },
    'zh-CN': {
      name: 'QQ 音乐',
      description: '支持 QQ 音乐的搜索、播放、歌手与歌单详情，以及扫码登录。',
      libraryHint: '登录后可查看 QQ 音乐中的「我喜欢」和「我的歌单」。',
      plans: {
        free: '免费',
        vip: '绿钻',
        svip: '超级会员',
      },
      account: {
        summary: '使用 QQ 音乐应用扫描二维码登录',
        scanned: '二维码已扫描，请在 QQ 音乐应用中选择「登录」。',
        dialogTitle: '登录 QQ 音乐',
        dialogHint: '请在 QQ 音乐应用中打开「我的」，进入右上角的「更多」，然后选择「扫一扫」。',
        qrAlt: 'QQ 音乐登录二维码',
      },
    },
  },
})
