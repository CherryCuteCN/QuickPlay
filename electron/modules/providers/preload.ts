import { installLyricPreload } from './lyric/preload.js'
import { installNeteasePreload } from './netease/preload.js'
import { installQQMusicPreload } from './qqmusic/preload.js'

export function installProvidersPreload() {
  return {
    qqmusic: installQQMusicPreload(),
    netease: installNeteasePreload(),
  }
}

/** The provider-neutral surface, mounted next to the per-provider ones. */
export function installLyricBridgePreload() {
  return installLyricPreload()
}
