/**
 * QQ Music provider registration.
 *
 * The client itself is environment-agnostic and stateful (it carries the
 * login credential). The host application decides where to instantiate it:
 * Electron main process or Nuxt server routes are the natural places since
 * QQ Music endpoints do not send CORS headers for browser pages.
 */

import { qqmusic } from './manifest'
import type { Provider } from '../../packages/providers/src/provider'
import { QQMusicClient, type QQMusicClientOptions } from './client'

export interface QQMusicProvider extends Provider {
  /** Build a client bound to the current credential. */
  createClient(options?: QQMusicClientOptions): QQMusicClient
}

export function createQQMusicProvider(): QQMusicProvider {
  return {
    ...qqmusic,
    createClient: (options?: QQMusicClientOptions) => new QQMusicClient(options),
  }
}
