import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WebContents } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { ONBOARDING_FINISH } from '../../electron/modules/onboarding/contract'
import { PLAYER_PLAY } from '../../electron/modules/player/contract'
import { providerChannels } from '../../electron/modules/providers/contract'
import { SHORTCUTS_LIST, SHORTCUTS_SET, SHORTCUTS_SUSPEND } from '../../electron/modules/shortcuts/contract'

const mocks = vi.hoisted(() => ({
  installLyrics: vi.fn(),
  installMedia: vi.fn(),
  installTray: vi.fn(),
  installUpdater: vi.fn(),
  loadRenderer: vi.fn(),
  openSettings: vi.fn(),
  reportStartupFailure: vi.fn(),
  toggleSearch: vi.fn(),
}))
const app = Object.assign(new EventEmitter(), {
  isPackaged: true,
  commandLine: { appendSwitch: vi.fn() },
  getPath: () => profile,
  getVersion: () => '0.1.0',
  quit: vi.fn(),
  requestSingleInstanceLock: () => true,
  setAppUserModelId: vi.fn(),
  setName: vi.fn(),
  whenReady: async () => {},
})
const requests = new Map<string, (...args: unknown[]) => unknown>()
const ipcMain = Object.assign(new EventEmitter(), {
  handle: (channel: string, listener: (...args: unknown[]) => unknown) => requests.set(channel, listener),
})
const activeShortcuts = new Map<string, () => void>()
let profile: string
let wizard: TestWindow
let registerRendererContents: typeof import('../../electron/modules/host/ipc').registerRendererContents

class TestWindow extends EventEmitter {
  webContents = Object.assign(new EventEmitter(), {
    mainFrame: { url: 'app://localhost/onboarding' },
    isDestroyed: () => false,
  })

  close = vi.fn()
  isVisible = () => true
  isMinimized = () => false

  ipcEvent() {
    return { sender: this.webContents, senderFrame: this.webContents.mainFrame }
  }
}

vi.mock('electron', () => ({
  app,
  BrowserWindow: Object.assign(TestWindow, { fromWebContents: () => wizard }),
  Menu: { setApplicationMenu: vi.fn() },
  ipcMain,
  screen: {
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    getDisplayNearestPoint: () => ({}),
  },
  globalShortcut: {
    register: (accelerator: string, callback: () => void) => {
      activeShortcuts.set(accelerator, callback)
      return true
    },
    unregister: (accelerator: string) => activeShortcuts.delete(accelerator),
  },
}))
vi.mock('../../electron/diag/account.js', () => ({ DIAG_ACCOUNT_ARGUMENT: '--diag-account' }))
vi.mock('../../electron/diag/verify-crash.js', () => ({ VERIFY_CRASH_ARGUMENT: '--verify-crash' }))
vi.mock('../../electron/modules/chrome/main.js', () => ({ restoreChrome: vi.fn(), settingsWindowChrome: () => ({}) }))
vi.mock('../../electron/modules/crash/index.js', () => ({
  installCrashHandlers: vi.fn(),
  reportStartupFailure: mocks.reportStartupFailure,
}))
vi.mock('../../electron/modules/host/index.js', () => ({ installHost: vi.fn(), registerPrivilegedScheme: vi.fn() }))
vi.mock('../../electron/modules/host/load.js', () => ({ loadRenderer: mocks.loadRenderer }))
vi.mock('../../electron/modules/library/index.js', () => ({ installLibraryModule: vi.fn() }))
vi.mock('../../electron/modules/library/main.js', () => ({ toggleLibraryWindow: vi.fn() }))
vi.mock('../../electron/modules/log/index.js', () => ({
  captureConsole: vi.fn(),
  installLogFile: vi.fn(),
  logger: () => ({ info: vi.fn() }),
}))
vi.mock('../../electron/modules/media/index.js', () => ({ installMedia: mocks.installMedia }))
vi.mock('../../electron/modules/media/main.js', () => ({ sendMediaCommand: vi.fn() }))
vi.mock('../../electron/modules/notify/index.js', () => ({ installNotifyModule: vi.fn() }))
vi.mock('../../electron/modules/onboarding/reveal.js', () => ({ centeredBounds: () => ({}), revealOnboarding: vi.fn() }))
vi.mock('../../electron/modules/providers/index.js', () => ({ installProviders: vi.fn() }))
vi.mock('../../electron/modules/search/main.js', () => ({ registerSearchIpc: vi.fn() }))
vi.mock('../../electron/modules/shell/main.js', () => ({
  refreshShellMenu: vi.fn(),
  wantsSettings: (argv: string[]) => argv.includes('--open-settings'),
}))
vi.mock('../../electron/modules/tray/main.js', () => ({ installTray: mocks.installTray }))
vi.mock('../../electron/modules/updater/main.js', () => ({ installUpdaterModule: mocks.installUpdater }))
vi.mock('../../electron/modules/windows/activation.js', () => ({ startWithoutDockIcon: vi.fn() }))
vi.mock('../../electron/modules/windows/index.js', () => ({ installWindows: vi.fn(), openSettingsWindow: mocks.openSettings }))
vi.mock('../../electron/modules/windows/lyrics.js', () => ({ installLyrics: mocks.installLyrics, toggleLyricsWindow: vi.fn() }))
vi.mock('../../electron/modules/windows/player.js', () => ({ installPlayer: vi.fn(), togglePlayerWindow: vi.fn() }))
vi.mock('../../electron/modules/windows/registry.js', () => ({
  bindWindow: (window: TestWindow) => {
    wizard = window
    registerRendererContents(window.webContents as unknown as WebContents, 'onboarding')
  },
  heldWindow: () => wizard,
  showWindow: vi.fn(),
  webPreferences: () => ({}),
}))
vi.mock('../../electron/modules/windows/search.js', () => ({ installSearch: vi.fn(), toggleSearchWindow: mocks.toggleSearch }))
vi.mock('../../electron/modules/windows/settings.js', () => ({ openSettingsWindow: mocks.openSettings }))

afterEach(() => {
  rmSync(profile, { recursive: true, force: true })
})

it('keeps the desktop locked until setup closes, then enables features without opening a window', async () => {
  profile = mkdtempSync(join(tmpdir(), 'quickplay-setup-'))
  const ipc = await import('../../electron/modules/host/ipc')
  registerRendererContents = ipc.registerRendererContents
  const { runShortcut } = await import('../../electron/modules/shortcuts/main')
  await import('../../electron/main')
  expect(mocks.loadRenderer).toHaveBeenCalledOnce()
  expect(mocks.loadRenderer).toHaveBeenCalledWith(wizard, '/onboarding', false)
  expect(mocks.installUpdater).not.toHaveBeenCalled()
  expect(mocks.installMedia).not.toHaveBeenCalled()
  expect(mocks.installTray).not.toHaveBeenCalled()
  expect(mocks.installLyrics).not.toHaveBeenCalled()
  expect(activeShortcuts.size).toBe(0)

  const event = wizard.ipcEvent()
  expect(requests.get(SHORTCUTS_LIST)!(event)).toMatchObject({ bindings: expect.any(Array) })
  const accelerator = 'CommandOrControl+Alt+9'
  requests.get(SHORTCUTS_SUSPEND)!(event, true)
  expect(requests.get(SHORTCUTS_SET)!(event, 'openSearch', accelerator)).toMatchObject({ ok: true })
  requests.get(SHORTCUTS_SUSPEND)!(event, false)
  expect(activeShortcuts.size).toBe(0)
  runShortcut('openSearch')
  expect(mocks.toggleSearch).not.toHaveBeenCalled()

  const play = vi.fn()
  const playChannel = providerChannels({ id: 'qqmusic' }).play
  ipc.handleDesktopRequest(playChannel, play)
  ipc.onDesktopMessage(PLAYER_PLAY, play)
  expect(() => requests.get(playChannel)!(event)).toThrow('Invalid desktop IPC sender')
  ipcMain.emit(PLAYER_PLAY, event)
  expect(play).not.toHaveBeenCalled()

  requests.get(ONBOARDING_FINISH)!(event)
  expect(wizard.close).toHaveBeenCalledOnce()
  app.emit('second-instance', {}, ['--open-settings'])
  expect(mocks.installTray).not.toHaveBeenCalled()
  expect(mocks.openSettings).not.toHaveBeenCalled()
  expect(activeShortcuts.size).toBe(0)

  wizard.emit('closed')
  app.emit('window-all-closed')
  expect(app.quit).not.toHaveBeenCalled()
  expect(mocks.reportStartupFailure).not.toHaveBeenCalled()
  expect(mocks.installUpdater).toHaveBeenCalledOnce()
  expect(mocks.installMedia).toHaveBeenCalledOnce()
  expect(mocks.installTray).toHaveBeenCalledOnce()
  expect(mocks.installLyrics).toHaveBeenCalledExactlyOnceWith(false)
  expect(mocks.loadRenderer).toHaveBeenCalledOnce()
  expect(mocks.openSettings).not.toHaveBeenCalled()
  activeShortcuts.get(accelerator)!()
  expect(mocks.toggleSearch).toHaveBeenCalledOnce()
})
