import { installLyricIpc } from './lyric/ipc.js'
import { installQQMusic } from './qqmusic/ipc.js'

export function installProviders(): void {
  installLyricIpc()
  installQQMusic()
}
