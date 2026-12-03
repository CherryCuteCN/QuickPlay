import type { UpdateState } from '@quickplay/updater'

export const UPDATE_CHECK = 'updater:check'
export const UPDATE_INSTALL = 'updater:install'
export const UPDATE_MIRROR = 'updater:mirror'
export const UPDATE_READ = 'updater:read'
export const UPDATE_STATE = 'updater:state'

export interface UpdaterBridge {
  read: () => Promise<UpdateState>
  check: () => Promise<void>
  install: () => Promise<void>
  setMirror: (enabled: boolean) => Promise<void>
  onState: (listener: (state: UpdateState) => void) => () => void
}
