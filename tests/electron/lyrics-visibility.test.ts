import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LYRICS_DISPLAY, LYRICS_HIDE, LYRICS_HOVER, LYRICS_READY, LYRICS_STATE } from '../../electron/modules/lyrics/contract'

const app = new EventEmitter()
const ipcMain = new EventEmitter()
let profile: string
let overlay: TestWindow | undefined
let cursor: Electron.Point
let registerRendererContents: typeof import('../../electron/modules/host/ipc').registerRendererContents

vi.mock('electron', () => {
  const display = { x: 0, y: 0, width: 1440, height: 900 }
  return {
    app: Object.assign(app, { getPath: () => profile, isPackaged: true }),
    ipcMain: Object.assign(ipcMain, { handle: vi.fn() }),
    BrowserWindow: TestWindow,
    dialog: {},
    screen: {
      getCursorScreenPoint: () => cursor,
      getAllDisplays: () => [{ bounds: display, workArea: display }],
      getDisplayNearestPoint: () => ({ bounds: display, workArea: display }),
    },
  }
})
vi.mock('../../electron/modules/host/load.js', () => ({ loadRenderer: vi.fn() }))
vi.mock('../../electron/modules/windows/registry.js', () => ({
  attachLyrics: (win: TestWindow) => {
    registerRendererContents(win.webContents as unknown as Electron.WebContents, 'lyrics')
    overlay = win
  },
  heldWindow: (slot: string) => slot === 'lyrics' ? overlay ?? null : null,
  webPreferences: () => ({}),
}))

class TestWindow extends EventEmitter {
  private visible = false
  webContents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    mainFrame: { url: 'app://localhost/lyrics' },
    send: vi.fn(),
  })
  ipcEvent = () => ({ sender: this.webContents, senderFrame: this.webContents.mainFrame })
  isDestroyed = () => false
  isVisible = () => this.visible
  showInactive = () => { this.visible = true }
  hide = () => { this.visible = false }
  getContentBounds = () => ({ x: 0, y: 0, width: 720, height: 165 })
  setContentBounds = vi.fn()
  setAlwaysOnTop = vi.fn()
  setIgnoreMouseEvents = vi.fn()
  moveTop = vi.fn()
}

async function start(restoreWindow = true) {
  vi.resetModules()
  app.removeAllListeners()
  ipcMain.removeAllListeners()
  overlay = undefined
  const ipc = await import('../../electron/modules/host/ipc')
  registerRendererContents = ipc.registerRendererContents
  const lyrics = await import('../../electron/modules/windows/lyrics')
  lyrics.installLyrics(restoreWindow)
  return lyrics
}

beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(), 'quickplay-lyrics-'))
  cursor = { x: 0, y: 0 }
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  rmSync(profile, { force: true, recursive: true })
})

it('restores open lyrics after quit and keeps them closed after an explicit hide', async () => {
  const lyrics = await start()
  expect(overlay).toBeUndefined()
  lyrics.toggleLyricsWindow()
  const first = overlay!
  expect(first.isVisible()).toBe(false)
  ipcMain.emit(LYRICS_READY, { ...first.ipcEvent(), senderFrame: { url: 'app://localhost/lyrics' } })
  expect(first.isVisible()).toBe(false)
  ipcMain.emit(LYRICS_READY, first.ipcEvent())
  expect(first.isVisible()).toBe(true)
  app.emit('before-quit')
  const preventDefault = vi.fn()
  first.emit('close', { preventDefault })
  expect(preventDefault).not.toHaveBeenCalled()

  await start()
  const restored = overlay!
  expect(restored.isVisible()).toBe(false)
  ipcMain.emit(LYRICS_READY, restored.ipcEvent())
  expect(restored.isVisible()).toBe(true)
  expect(restored.webContents.send).toHaveBeenCalledWith(LYRICS_STATE, expect.objectContaining({ open: true }))
  ipcMain.emit(LYRICS_HIDE, restored.ipcEvent())
  expect(restored.webContents.send).toHaveBeenCalledWith(LYRICS_STATE, expect.objectContaining({ open: false }))
  vi.advanceTimersByTime(180)
  expect(restored.isVisible()).toBe(false)

  await start()
  expect(overlay).toBeUndefined()
})

it('defaults to closed for existing profiles and saves a toggle off while loading', async () => {
  writeFileSync(join(profile, 'lyrics.json'), JSON.stringify({ locked: true, fontSize: 42 }))
  const lyrics = await start()
  expect(overlay).toBeUndefined()
  lyrics.toggleLyricsWindow()
  lyrics.toggleLyricsWindow()
  const win = overlay!
  ipcMain.emit(LYRICS_READY, win.ipcEvent())
  expect(win.isVisible()).toBe(false)
  expect(win.webContents.send).toHaveBeenCalledWith(LYRICS_STATE, expect.objectContaining({
    open: false,
    locked: true,
    fontSize: 42,
  }))
  await start()
  expect(overlay).toBeUndefined()
})

it('waits for the first explicit open when starting after onboarding', async () => {
  writeFileSync(join(profile, 'lyrics.json'), JSON.stringify({ open: true }))
  const lyrics = await start(false)
  expect(overlay).toBeUndefined()

  lyrics.toggleLyricsWindow()
  const win = overlay!
  ipcMain.emit(LYRICS_READY, win.ipcEvent())
  expect(win.isVisible()).toBe(true)
})

it('saves reopening during the hide animation', async () => {
  const lyrics = await start()
  lyrics.toggleLyricsWindow()
  const win = overlay!
  ipcMain.emit(LYRICS_READY, win.ipcEvent())
  lyrics.toggleLyricsWindow()
  lyrics.toggleLyricsWindow()
  vi.advanceTimersByTime(180)
  expect(win.isVisible()).toBe(true)
  await start()
  expect(overlay).toBeDefined()
})

it('captures clicks only on the unlock button and releases them during the close animation', async () => {
  writeFileSync(join(profile, 'lyrics.json'), JSON.stringify({ open: true, locked: true }))
  await start()
  const win = overlay!
  ipcMain.emit(LYRICS_READY, win.ipcEvent())

  for (const point of [{ x: 377, y: 25 }, { x: 360, y: 41 }, { x: 344, y: 9 }]) {
    cursor = { x: 360, y: 25 }
    vi.advanceTimersByTime(40)
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
    cursor = point
    vi.advanceTimersByTime(40)
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true, { forward: true })
  }

  cursor = { x: 360, y: 25 }
  vi.advanceTimersByTime(40)
  expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
  ipcMain.emit(LYRICS_HIDE, win.ipcEvent())
  vi.advanceTimersByTime(40)
  expect(win.isVisible()).toBe(true)
  expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true, { forward: true })
})

it('releases clicks during a renderer reload and restores hover when ready', async () => {
  writeFileSync(join(profile, 'lyrics.json'), JSON.stringify({ open: true }))
  await start()
  const win = overlay!
  ipcMain.emit(LYRICS_READY, win.ipcEvent())
  expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)

  win.webContents.emit('did-start-loading')
  vi.advanceTimersByTime(40)
  expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true, { forward: true })
  win.webContents.send.mockClear()
  ipcMain.emit(LYRICS_READY, win.ipcEvent())
  expect(win.webContents.send).toHaveBeenCalledWith(LYRICS_HOVER, true)
  expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
})

it('saves the two supplemental lyric preferences independently', async () => {
  writeFileSync(join(profile, 'lyrics.json'), JSON.stringify({ open: true }))
  await start()
  const win = overlay!
  const event = win.ipcEvent()
  ipcMain.emit(LYRICS_READY, event)
  const expectDisplay = (translation: boolean, romanization: boolean) => {
    expect(overlay!.webContents.send).toHaveBeenLastCalledWith(LYRICS_STATE, expect.objectContaining({
      showTranslation: translation,
      showRomanization: romanization,
    }))
  }
  // The initial show cue follows the state broadcast.
  expect(win.webContents.send).toHaveBeenCalledWith(LYRICS_STATE, expect.objectContaining({
    showTranslation: true,
    showRomanization: false,
  }))
  ipcMain.emit(LYRICS_DISPLAY, event, 'showRomanization', true)
  expectDisplay(true, true)
  ipcMain.emit(LYRICS_DISPLAY, event, 'showTranslation', false)
  expectDisplay(false, true)
  ipcMain.emit(LYRICS_DISPLAY, event, 'showRomanization', false)
  expectDisplay(false, false)
  ipcMain.emit(LYRICS_DISPLAY, event, 'showRomanization', true)

  await start()
  ipcMain.emit(LYRICS_READY, overlay!.ipcEvent())
  expect(overlay!.webContents.send).toHaveBeenCalledWith(LYRICS_STATE, expect.objectContaining({
    showTranslation: false,
    showRomanization: true,
  }))
})
