import { installQQMusicPreload } from './qqmusic/preload.js'

export function installProvidersPreload() {
  return {
    qqmusic: installQQMusicPreload(),
  }
}
