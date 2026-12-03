import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { revealOnboarding } from '../../electron/modules/onboarding/reveal'

const mocks = vi.hoisted(() => ({
  createGlow: vi.fn(),
  showWindow: vi.fn(),
}))

vi.mock('electron', () => ({
  BrowserWindow: class {
    constructor(options: Electron.BrowserWindowConstructorOptions) {
      return mocks.createGlow(options)
    }
  },
  screen: {
    getDisplayMatching: () => ({
      bounds: { x: -1600, y: 125, width: 1600, height: 1000 },
      workArea: { x: -1496, y: 149, width: 1496, height: 904 },
    }),
  },
}))
vi.mock('node:timers/promises', () => ({
  setTimeout: (ms: number, value?: unknown) => new Promise(resolve => setTimeout(resolve, ms, value)),
}))
vi.mock('../../electron/modules/chrome/main.js', () => ({ syncSettingsMaterial: vi.fn() }))
vi.mock('../../electron/modules/host/url.js', () => ({ rendererUrl: (path: string) => path }))
vi.mock('../../electron/modules/windows/activation.js', () => ({ setRegularWindowOpen: vi.fn() }))
vi.mock('../../electron/modules/windows/registry.js', () => ({ showWindow: mocks.showWindow }))

class TestWindow extends EventEmitter {
  isDestroyed = vi.fn(() => false)
  getBounds = vi.fn(() => ({ x: -1300, y: 250, width: 1080, height: 760 }))
  getContentBounds = vi.fn(() => ({ x: -1440, y: 225, width: 1600, height: 1000 }))
  setOpacity = vi.fn()
  setIgnoreMouseEvents = vi.fn()
  loadURL = vi.fn(async (_url: string) => {})
  showInactive = vi.fn()
  destroy = vi.fn(() => { this.isDestroyed.mockReturnValue(true) })
  webContents = Object.assign(new EventEmitter(), {
    executeJavaScript: vi.fn(async (_source: string) => 0),
    setWindowOpenHandler: vi.fn(),
  })
}

describe('first-run window reveal', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  })

  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(process, 'platform', platform)
  })

  it('holds the full-display glow and the logo before revealing setup underneath', async () => {
    const window = new TestWindow()
    const glow = new TestWindow()
    glow.webContents.executeJavaScript.mockImplementationOnce(() => new Promise(resolve => setTimeout(resolve, 3000, 0)))
    mocks.createGlow.mockReturnValue(glow)

    const reveal = revealOnboarding(window as unknown as BrowserWindow, true)
    await vi.advanceTimersByTimeAsync(2999)
    expect(mocks.createGlow).toHaveBeenCalledWith(expect.objectContaining({
      x: -1600, y: 125, width: 1600, height: 1000,
    }))
    expect(glow.setIgnoreMouseEvents).toHaveBeenCalledWith(true)
    expect(glow.showInactive).toHaveBeenCalledOnce()
    expect(glow.webContents.executeJavaScript).toHaveBeenCalledWith('startSplash(0.4, 0.4, 3000, false)')
    expect(glow.setOpacity).not.toHaveBeenCalled()
    expect(mocks.showWindow).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1930)
    expect(glow.webContents.executeJavaScript).toHaveBeenLastCalledWith('rushLogo()')
    expect(mocks.showWindow).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(600)
    expect(window.setOpacity).toHaveBeenNthCalledWith(1, 0)
    expect(mocks.showWindow).toHaveBeenCalledWith(window)
    expect(glow.setOpacity).not.toHaveBeenCalled()
    expect(glow.destroy).not.toHaveBeenCalled()
    const opacity = window.setOpacity.mock.lastCall?.[0]
    expect(opacity).toBeGreaterThan(0)
    expect(opacity).toBeLessThan(1)

    await vi.advanceTimersByTimeAsync(200)
    const fadingGlow = glow.setOpacity.mock.lastCall?.[0]
    expect(fadingGlow).toBeGreaterThan(0)
    expect(fadingGlow).toBeLessThan(1)

    await vi.runAllTimersAsync()
    await reveal
    expect(window.setOpacity).toHaveBeenLastCalledWith(1)
    expect(glow.setOpacity).toHaveBeenLastCalledWith(0)
    expect(glow.destroy).toHaveBeenCalledOnce()
  })

  it('cues the logo rush on the final note and keeps playback alive through the handoff', async () => {
    const window = new TestWindow()
    const glow = new TestWindow()
    glow.webContents.executeJavaScript.mockResolvedValue(7730)
    mocks.createGlow.mockReturnValue(glow)
    const claimIntro = vi.fn()

    const reveal = revealOnboarding(window as unknown as BrowserWindow, true, claimIntro)
    await vi.advanceTimersByTimeAsync(300)
    expect(glow.webContents.executeJavaScript).toHaveBeenCalledWith('startSplash(0.4, 0.4, 3000, true)')
    expect(claimIntro).toHaveBeenCalledOnce()
    expect(glow.setOpacity).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(2099)
    expect(glow.webContents.executeJavaScript).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(1)
    expect(glow.webContents.executeJavaScript).toHaveBeenLastCalledWith('rushLogo()')
    expect(mocks.showWindow).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1880)
    expect(mocks.showWindow).toHaveBeenCalledWith(window)
    expect(window.setOpacity).toHaveBeenLastCalledWith(1)
    expect(glow.setOpacity).toHaveBeenLastCalledWith(0)
    expect(glow.destroy).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(3450)
    expect(glow.destroy).toHaveBeenCalledOnce()
    await vi.runAllTimersAsync()
    await reveal
  })

  it('still fades in setup if the glow cannot load', async () => {
    const window = new TestWindow()
    const glow = new TestWindow()
    glow.loadURL.mockRejectedValue(new Error('Missing asset'))
    mocks.createGlow.mockReturnValue(glow)

    const reveal = revealOnboarding(window as unknown as BrowserWindow, true)
    await vi.advanceTimersByTimeAsync(0)
    expect(glow.showInactive).not.toHaveBeenCalled()
    expect(window.setOpacity).toHaveBeenNthCalledWith(1, 0)
    expect(mocks.showWindow).toHaveBeenCalledWith(window)

    await vi.runAllTimersAsync()
    await reveal
    expect(window.setOpacity).toHaveBeenLastCalledWith(1)
    expect(glow.destroy).toHaveBeenCalledOnce()
  })

  it('opens setup without creating the glow when animation is disabled', async () => {
    const window = new TestWindow()

    await revealOnboarding(window as unknown as BrowserWindow, false)
    expect(mocks.createGlow).not.toHaveBeenCalled()
    expect(window.setOpacity).toHaveBeenCalledWith(1)
    expect(mocks.showWindow).toHaveBeenCalledWith(window)
  })

  it('plays the first-run sound without showing or waiting for the glow when animation is disabled', async () => {
    const window = new TestWindow()
    const glow = new TestWindow()
    glow.webContents.executeJavaScript.mockResolvedValue(7730)
    mocks.createGlow.mockReturnValue(glow)
    const claimIntro = vi.fn()

    const reveal = revealOnboarding(window as unknown as BrowserWindow, false, claimIntro)
    expect(window.setOpacity).toHaveBeenCalledWith(1)
    expect(mocks.showWindow).toHaveBeenCalledWith(window)

    await vi.advanceTimersByTimeAsync(100)
    expect(glow.showInactive).not.toHaveBeenCalled()
    expect(glow.webContents.executeJavaScript).toHaveBeenCalledWith('playIntro()')
    expect(claimIntro).toHaveBeenCalledOnce()
    expect(glow.destroy).not.toHaveBeenCalled()

    await vi.runAllTimersAsync()
    await reveal
    expect(glow.destroy).toHaveBeenCalledOnce()
  })

  it('leaves the intro pending when audio playback does not start', async () => {
    const window = new TestWindow()
    const glow = new TestWindow()
    mocks.createGlow.mockReturnValue(glow)
    const claimIntro = vi.fn()

    await revealOnboarding(window as unknown as BrowserWindow, false, claimIntro)

    expect(claimIntro).not.toHaveBeenCalled()
    expect(glow.destroy).toHaveBeenCalledOnce()
  })
})
