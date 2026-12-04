import { defineProviderManifest } from '../../packages/providers/src/provider'
import { NETEASE_QUALITY_TIERS } from './tiers'

const cdnOrigins = ['https://*.music.126.net', 'https://*.music.163.com']

export const netease = defineProviderManifest({
  id: 'netease',
  icon: 'netease/icon.png',
  theme: 'brand',
  qualityTiers: NETEASE_QUALITY_TIERS,
  refreshStatusChannel: 'status',
  signInStatus: 'cached',
  searchPlaylistDetails: true,
  probeResolvedQuality: true,
  artworkOrigins: cdnOrigins,
  mediaOrigins: cdnOrigins,
  translations: {
    en: {
      name: 'NetEase Cloud Music',
      description: 'NetEase Cloud Music search, playback, library access, and QR sign-in.',
      libraryHint: 'Sign in to view “Liked” and “My playlists” from NetEase Cloud Music.',
      plans: {
        free: 'Free',
        vip: 'Vinyl VIP',
        svip: 'Vinyl SVIP',
      },
      searchPlans: {
        vip: 'VIP',
        svip: 'Super VIP',
      },
      account: {
        summary: 'Sign in using the NetEase Cloud Music app',
        scanned: 'QR code scanned. Confirm sign-in in the NetEase Cloud Music app.',
        dialogTitle: 'Sign in to NetEase Cloud Music',
        dialogHint: 'In the NetEase Cloud Music app, open the scanner, scan this QR code, and confirm sign-in.',
        qrAlt: 'NetEase Cloud Music sign-in QR code',
        verificationRequired: 'NetEase Cloud Music requires additional security verification. If prompted in the mobile app, complete verification there and try signing in again.',
      },
      masterUnavailable: 'NetEase Cloud Music did not provide the master recording for this song. Playing at {delivered}.',
    },
    'zh-CN': {
      name: '网易云音乐',
      description: '支持网易云音乐的搜索、播放、音乐库和扫码登录。',
      libraryHint: '登录后可查看网易云音乐中的「我喜欢」和「我的歌单」。',
      plans: {
        free: '免费',
        vip: '黑胶 VIP',
        svip: '黑胶 SVIP',
      },
      searchPlans: {
        vip: 'VIP',
        svip: '超级会员',
      },
      account: {
        summary: '使用网易云音乐应用扫描二维码登录',
        scanned: '二维码已扫描，请在网易云音乐应用中确认登录。',
        dialogTitle: '登录网易云音乐',
        dialogHint: '请在网易云音乐应用中打开「扫一扫」，扫描此二维码并确认登录。',
        qrAlt: '网易云音乐登录二维码',
        verificationRequired: '网易云音乐要求进行额外的安全验证。如移动端应用提示验证，请完成验证后重新登录。',
      },
      masterUnavailable: '网易云音乐未提供该歌曲的母带音源，当前以 {delivered} 播放。',
    },
  },
})
