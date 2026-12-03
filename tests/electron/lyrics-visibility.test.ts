import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LYRICS_HIDE, LYRICS_READY, LYRICS_STATE } from '../../electron/modules/lyrics/contract'

const app = new EventEmitter()
const ipcMain = new EventEmitter()
let profile: string
let overlay: TestWindow | undefined

vi.mock('electron', () => {
  const display = { x: 0, y: 0, width: 1440, height: 900 }
  return {
    app: Object.assign(app, { getPath: () => profile }),
    ipcMain: Object.assign(ipcMain, { handle: vi.fn() }),
    BrowserWindow: TestWindow,
    dialog: {},
    screen: {
      getCursorScreenPoint: () => ({ x: 0, y: 0 }),
      getDisplayNearestPoint: () => ({ bounds: display, workArea: display }),
    },
  }
})
vi.mock('../../electron/modules/host/load.js', () => ({ loadRenderer: vi.fn() }))
vi.mock('../../electron/modules/windows/registry.js', () => ({
  attachLyrics: (win: TestWindow) => { overlay = win },
  heldWindow: (slot: string) => slot === 'lyrics' ? overlay ?? null : null,
  webPreferences: () => ({}),
}))

class TestWindow extends EventEmitter {
  private visible = false
  webContents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    send: vi.fn(),
  })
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

async function start() {
  vi.resetModules()
  app.removeAllListeners()
  ipcMain.removeAllListeners()
  overlay = undefined
  const lyrics = await import('../../electron/modules/windows/lyrics')
  lyrics.installLyrics()
  return lyrics
}

beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(), 'quickplay-lyrics-'))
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
  ipcMain.emit(LYRICS_READY, { sender: first.webContents })
  expect(first.isVisible()).toBe(true)
  app.emit('before-quit')
  const preventDefault = vi.fn()
  first.emit('close', { preventDefault })
  expect(preventDefault).not.toHaveBeenCalled()

  await start()
  const restored = overlay!
  expect(restored.isVisible()).toBe(false)
  ipcMain.emit(LYRICS_READY, { sender: restored.webContents })
  expect(restored.isVisible()).toBe(true)
  expect(restored.webContents.send).toHaveBeenCalledWith(LYRICS_STATE, expect.objectContaining({ open: true }))
  ipcMain.emit(LYRICS_HIDE, { sender: restored.webContents })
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
  ipcMain.emit(LYRICS_READY, { sender: win.webContents })
  expect(win.isVisible()).toBe(false)
  expect(win.webContents.send).toHaveBeenCalledWith(LYRICS_STATE, expect.objectContaining({
    open: false,
    locked: true,
    fontSize: 42,
  }))
  await start()
  expect(overlay).toBeUndefined()
})

it('saves reopening during the hide animation', async () => {
  const lyrics = await start()
  lyrics.toggleLyricsWindow()
  const win = overlay!
  ipcMain.emit(LYRICS_READY, { sender: win.webContents })
  lyrics.toggleLyricsWindow()
  lyrics.toggleLyricsWindow()
  vi.advanceTimersByTime(180)
  expect(win.isVisible()).toBe(true)
  await start()
  expect(overlay).toBeDefined()
})
