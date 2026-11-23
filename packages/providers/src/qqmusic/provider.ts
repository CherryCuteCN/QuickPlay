/**
 * QQ Music provider registration.
 *
 * The client itself is environment-agnostic and stateful (it carries the
 * login credential). The host application decides where to instantiate it:
 * Electron main process or Nuxt server routes are the natural places since
 * QQ Music endpoints do not send CORS headers for browser pages.
 */

import type { Provider } from '../provider'
import { QQMusicClient, type QQMusicClientOptions } from './client'

export interface QQMusicProvider extends Provider {
  /** Build a client bound to the current credential. */
  createClient(options?: QQMusicClientOptions): QQMusicClient
}

export function createQQMusicProvider(): QQMusicProvider {
  return {
    id: 'qqmusic',
    name: 'QQ Music',
    description: 'QQ Music search, playback URLs, artist and playlist metadata (QR login supported).',
    createClient: (options?: QQMusicClientOptions) => new QQMusicClient(options),
  }
}
