import { EventEmitter } from 'node:events'
import { autoUpdater as nativeUpdater, type IpcMainInvokeEvent } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateState } from '@quickplay/updater'
import { UPDATE_CHECK, UPDATE_STATE } from '../../electron/modules/updater/contract.js'
import { installUpdaterModule } from '../../electron/modules/updater/main.js'

const mocks = vi.hoisted(() => {
  const frame = { url: 'app://quickplay/settings/about' }
  return {
    frame,
    webContents: { mainFrame: frame, send: vi.fn<(channel: string, state: UpdateState) => void>() },
    handle: vi.fn<(channel: string, listener: (event: IpcMainInvokeEvent) => Promise<void>) => void>(),
    inspectSignature: vi.fn(),
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    useReleaseFeed: vi.fn(),
  }
})

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    app: { isPackaged: true, getVersion: () => '0.1.1', getPath: () => '/Applications/QuickPlay.app/Contents/MacOS/QuickPlay' },
    autoUpdater: new EventEmitter(),
    net: {},
  }
})
vi.mock('node:child_process', () => ({
  execFile: Object.assign(() => {}, { [Symbol.for('nodejs.util.promisify.custom')]: mocks.inspectSignature }),
}))
vi.mock('@quickplay/updater', () => ({
  desktopUpdater: () => ({
    isUpdaterActive: () => true,
    on: vi.fn(),
    checkForUpdates: mocks.checkForUpdates,
    downloadUpdate: mocks.downloadUpdate,
  }),
  isNewerRelease: () => true,
  latestStableRelease: async () => ({ tag: 'v0.1.2', version: '0.1.2' }),
  useReleaseFeed: mocks.useReleaseFeed,
}))
vi.mock('../../electron/modules/host/ipc.js', () => ({ handleDesktopRequest: mocks.handle }))
vi.mock('../../electron/modules/host/url.js', () => ({ rendererUrl: () => 'app://quickplay/' }))
vi.mock('../../electron/modules/log/index.js', () => ({ logger: () => ({ warn: vi.fn() }) }))
vi.mock('../../electron/modules/windows/registry.js', () => ({ heldWindow: () => ({ webContents: mocks.webContents }) }))
vi.mock('../../electron/modules/updater/store.js', () => ({
  configuredMirror: () => new URL('https://mirror.example/'),
  readMirrorPreference: () => true,
  saveMirrorPreference: vi.fn(),
}))

function check() {
  installUpdaterModule()
  const listener = mocks.handle.mock.calls.find(([channel]) => channel === UPDATE_CHECK)![1]
  return listener({ sender: mocks.webContents, senderFrame: mocks.frame } as unknown as IpcMainInvokeEvent)
}

describe('macOS update signatures', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  const nativeEvents: EventEmitter = nativeUpdater
  const signatureError = new Error('Code signature at URL file:///QuickPlay.app/ did not pass validation: code failed to satisfy specified code requirement(s)')

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
    mocks.inspectSignature.mockReset().mockResolvedValue({ stderr: 'Authority=Developer ID Application: QuickPlay\n' })
    mocks.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true })
    mocks.downloadUpdate.mockReset()
  })

  afterEach(() => {
    Object.defineProperty(process, 'platform', platform)
    nativeEvents.removeAllListeners()
  })

  it('offers manual installation before downloading on an ad-hoc signed install', async () => {
    mocks.inspectSignature.mockResolvedValue({ stderr: 'Signature=adhoc\nTeamIdentifier=not set\n' })

    await check()

    expect(mocks.checkForUpdates).not.toHaveBeenCalled()
    expect(mocks.downloadUpdate).not.toHaveBeenCalled()
    expect(mocks.webContents.send).toHaveBeenLastCalledWith(UPDATE_STATE, expect.objectContaining({
      phase: 'manualSignature', latestVersion: '0.1.2', progress: null,
    }))
  })

  it('offers manual installation without retrying the mirror asset after a signature rejection', async () => {
    mocks.downloadUpdate.mockRejectedValue(signatureError)

    await check()

    expect(mocks.downloadUpdate).toHaveBeenCalledOnce()
    expect(mocks.webContents.send).toHaveBeenLastCalledWith(UPDATE_STATE, expect.objectContaining({
      phase: 'manualSignature', mirrorFallback: false,
    }))
  })

  it('reports a native signature rejection after the download promise resolves', async () => {
    mocks.downloadUpdate.mockImplementation(async () => {
      setImmediate(() => nativeEvents.emit('error', signatureError))
    })

    await check()

    expect(mocks.webContents.send).toHaveBeenLastCalledWith(UPDATE_STATE, expect.objectContaining({ phase: 'manualSignature' }))
  })

  it('retries a failed mirror download and waits for native verification before becoming ready', async () => {
    mocks.downloadUpdate.mockRejectedValueOnce(new Error('Mirror connection closed')).mockImplementationOnce(async () => {
      setImmediate(() => nativeEvents.emit('update-downloaded'))
    })

    await check()

    expect(mocks.downloadUpdate).toHaveBeenCalledTimes(2)
    expect(mocks.webContents.send).toHaveBeenLastCalledWith(UPDATE_STATE, expect.objectContaining({
      phase: 'ready', mirrorFallback: true,
    }))
  })
})
