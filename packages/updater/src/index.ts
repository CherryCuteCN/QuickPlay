export { isNewerRelease, latestStableRelease, updateMirrorUrl } from './release.js'
export { desktopUpdater, useReleaseFeed } from './desktop.js'

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'current'
  | 'noRelease'
  | 'manual'
  | 'manualSignature'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'checkFailed'
  | 'downloadFailed'
  | 'installFailed'

export interface UpdateState {
  currentVersion: string
  latestVersion: string | null
  phase: UpdatePhase
  progress: number | null
  mirrorAvailable: boolean
  mirrorEnabled: boolean
  mirrorFallback: boolean
}
