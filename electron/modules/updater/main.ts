import { handleDesktopRequest } from '../host/ipc.js'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { app, autoUpdater as nativeUpdater, net, type IpcMainInvokeEvent } from 'electron'
import { desktopUpdater, isNewerRelease, latestStableRelease, useReleaseFeed, type UpdateState } from '@quickplay/updater'
import { rendererUrl } from '../host/url.js'
import { logger } from '../log/index.js'
import { heldWindow } from '../windows/registry.js'
import { UPDATE_CHECK, UPDATE_INSTALL, UPDATE_MIRROR, UPDATE_READ, UPDATE_STATE } from './contract.js'
import { configuredMirror, readMirrorPreference, saveMirrorPreference } from './store.js'

const runFile = promisify(execFile)

async function isAdHocSigned(): Promise<boolean> {
  const { stderr } = await runFile('/usr/bin/codesign', ['--display', '--verbose=4', app.getPath('exe')], { timeout: 5_000 })
  return /^Signature=adhoc$/m.test(stderr)
}

function isMacSignatureError(error: unknown): boolean {
  return process.platform === 'darwin' && error instanceof Error
    && /^Code signature at URL .+ did not pass validation:/.test(error.message)
}

export function installUpdaterModule(): void {
  const log = logger('updater')
  const updater = app.isPackaged ? desktopUpdater() : null
  const mirror = configuredMirror()
  let state: UpdateState = {
    currentVersion: app.getVersion(),
    latestVersion: null,
    phase: 'idle',
    progress: null,
    mirrorAvailable: Boolean(mirror),
    mirrorEnabled: Boolean(mirror) && readMirrorPreference(),
    mirrorFallback: false,
  }
  let pending: Promise<void> | undefined

  function publish(patch: Partial<UpdateState>): void {
    state = { ...state, ...patch }
    heldWindow('settings')?.webContents.send(UPDATE_STATE, state)
  }

  updater?.on('error', (error) => {
    log.warn('Electron updater reported an error', { error })
    if (state.phase === 'installing')
      publish({ phase: 'installFailed' })
  })

  updater?.on('download-progress', ({ percent }) => {
    const progress = Math.round(percent)
    if (state.phase === 'downloading' && Number.isFinite(progress) && progress !== state.progress)
      publish({ progress: Math.max(0, Math.min(100, progress)) })
  })

  async function check(): Promise<void> {
    publish({ phase: 'checking', latestVersion: null, progress: null, mirrorFallback: false })
    let usingMirror: URL | undefined
    try {
      const release = await latestStableRelease(net.request)
      publish({ latestVersion: release?.version ?? null })
      if (!release) {
        publish({ phase: 'noRelease' })
        return
      }
      if (!isNewerRelease(release.version, state.currentVersion)) {
        publish({ phase: 'current' })
        return
      }
      if (!updater?.isUpdaterActive()) {
        publish({ phase: 'manual' })
        return
      }
      if (process.platform === 'darwin' && await isAdHocSigned()) {
        publish({ phase: 'manualSignature' })
        return
      }

      useReleaseFeed(updater, release, () => usingMirror)
      const result = await updater.checkForUpdates()
      if (!result?.isUpdateAvailable) {
        publish({ phase: 'manual' })
        return
      }

      usingMirror = state.mirrorEnabled ? mirror ?? undefined : undefined
      updater.disableDifferentialDownload = true
      publish({ phase: 'downloading' })
      const nativeCheck = process.platform === 'darwin' ? new AbortController() : undefined
      // The macOS download promise can settle before Squirrel has verified the app.
      const verified = nativeCheck && once(nativeUpdater, 'update-downloaded', { signal: nativeCheck.signal })
        .then(() => ({ verified: true as const }), (error: unknown) => ({ verified: false as const, error }))
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        try {
          await updater.downloadUpdate()
        }
        catch (error) {
          if (!usingMirror || isMacSignatureError(error))
            throw error
          log.warn('Update mirror failed, retrying from GitHub', { error })
          usingMirror = undefined
          publish({ mirrorFallback: true, progress: null })
          await updater.downloadUpdate()
        }
        if (verified) {
          timer = setTimeout(() => nativeCheck?.abort(new Error('macOS update verification timed out')), 60_000)
          const result = await verified
          if (!result.verified)
            throw result.error
        }
      }
      finally {
        clearTimeout(timer)
        nativeCheck?.abort()
      }
      publish({ phase: 'ready', progress: null })
    }
    catch (error) {
      log.warn('Could not complete the update', { error })
      if (state.phase === 'downloading' && isMacSignatureError(error))
        publish({ phase: 'manualSignature', progress: null })
      else if (state.phase === 'downloading')
        publish({ phase: 'downloadFailed', progress: null })
      else
        publish({ phase: state.latestVersion ? 'manual' : 'checkFailed' })
    }
  }

  function checkOnce(): Promise<void> | undefined {
    if (state.phase !== 'ready' && state.phase !== 'installing' && state.phase !== 'installFailed')
      pending ??= check().finally(() => { pending = undefined })
    return pending
  }

  function assertSettingsWindow(event: IpcMainInvokeEvent): void {
    const win = heldWindow('settings')
    const frame = event.senderFrame
    const url = frame && URL.parse(frame.url)
    const expected = new URL(rendererUrl('/'))
    if (
      !win || !url
      || event.sender !== win.webContents || frame !== win.webContents.mainFrame
      || url.protocol !== expected.protocol || url.host !== expected.host
    )
      throw new Error('Invalid updater window')
  }

  handleDesktopRequest(UPDATE_READ, (event) => {
    assertSettingsWindow(event)
    return state
  })
  handleDesktopRequest(UPDATE_CHECK, (event) => {
    assertSettingsWindow(event)
    return checkOnce()
  })
  handleDesktopRequest(UPDATE_MIRROR, (event, enabled: unknown) => {
    assertSettingsWindow(event)
    if (!mirror || typeof enabled !== 'boolean' || state.phase === 'downloading' || state.phase === 'installing')
      return
    saveMirrorPreference(enabled)
    publish({ mirrorEnabled: enabled })
  })
  handleDesktopRequest(UPDATE_INSTALL, (event) => {
    assertSettingsWindow(event)
    if (!updater || (state.phase !== 'ready' && state.phase !== 'installFailed'))
      return
    publish({ phase: 'installing' })
    try {
      updater.quitAndInstall(true, true)
    }
    catch (error) {
      log.warn('Could not install update', { error })
      publish({ phase: 'installFailed' })
    }
  })
}
