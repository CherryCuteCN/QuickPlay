/**
 * Lyrics overlay.
 *
 * A small always-on-top card that floats over whatever the listener is doing.
 * It is its own renderer: the capsule owns the audio element, and this window
 * only paints the words. Playback position arrives as a clock sample and the
 * page interpolates between samples, so the fill stays smooth without a message
 * on every animation frame.
 *
 * The window is exactly the card. A transparent gutter around it would swallow
 * clicks meant for the app behind (the same reason the capsule is the size of
 * its pill). Locking goes further: `setIgnoreMouseEvents` lets the click fall
 * through the card. The main process watches the cursor, because a click-through
 * window receives no moves while another app is focused: the whole card takes
 * the click back while it is unlocked and the pointer is on it, and a locked
 * card takes it back only over the unlock control.
 */

import { app, BrowserWindow, ipcMain, screen, type WebContents } from 'electron'
import {
  clampLyricFont,
  isLyricClock,
  LYRIC_FONT_DEFAULT,
  type LyricClock,
  type LyricWindowState,
} from '../../../shared/lyrics.js'
import { followBackdrop, nudgeBackdrop, offerBackdropProbes, restBackdrop } from '../lyrics/backdrop.js'
import { bestDisplay, cardArea, clampOrigin } from '../lyrics/geometry.js'
import {
  LYRICS_CLOCK,
  LYRICS_HOVER,
  LYRICS_FONT,
  LYRICS_HIDDEN,
  LYRICS_HIDE,
  LYRICS_LOCK,
  LYRICS_PROBE,
  LYRICS_READY,
  LYRICS_SHOWN,
  LYRICS_STATE,
  LYRICS_SYNC,
  LYRICS_TOGGLE,
} from '../lyrics/contract.js'
import { readLyricPlacement, writeLyricPlacement, type LyricPlacement } from '../lyrics/store.js'
import { loadRenderer } from '../host/load.js'
import { attachLyrics, heldWindow, webPreferences } from './registry.js'

/**
 * One line wide. A longer line slides inside the card, so the window the
 * listener drags stays a caption instead of a bar.
 */
const CARD_WIDTH = 720
/** Breathing room between the card and the side and bottom edges of the screen. */
const EDGE_MARGIN = 16
/**
 * The level the card paints at.
 *
 * macOS clamps a `floating` window to the work area, so a card parked over the
 * menu bar was silently pushed back down the moment it was shown — the drag
 * looked like it worked and then snapped away. `status` sits above both the
 * menu bar and the Dock, which is what makes the top of the screen usable. The
 * window is still exactly the card, so the bar is only covered where it is.
 */
const CARD_LEVEL: Parameters<Electron.BrowserWindow['setAlwaysOnTop']>[1] = process.platform === 'darwin' ? 'status' : 'floating'
/** Must match the exit tween in `app/pages/lyrics.vue`. */
const EXIT_MS = 180
/** How often the cursor is compared with the card. Fast enough that a click lands. */
const POINTER_MS = 40
/**
 * The locked unlock control, in CSS pixels. Must match `.qp-lyrics-unlock`:
 * a 32px button, centered, 8px from the top of the card.
 */
const UNLOCK_SIZE = 32
const UNLOCK_TOP = 8
/** Extra room around that button, so the click does not have to be exact. */
const UNLOCK_SLOP = 22

let installed = false
/** The last playback sample. Kept across hides, so reopening is already in time. */
let latest: LyricClock | null = null
/** Remembered origin, type size, and lock. Read once, written as it changes. */
let placement: LyricPlacement = { x: null, y: null, fontSize: LYRIC_FONT_DEFAULT, locked: false }
/** A show request that arrived before the page could listen. */
let pendingPresent = false
/** Whether that pending show should still play the entrance. */
let pendingAnimate = true
/** Whether the page has mounted and registered its handlers. */
let pageReady = false
/** Set while the card is animating out, so a second press can reverse it. */
let hiding = false
let hideTimer: NodeJS.Timeout | undefined
let quitting = false
let pointerTimer: NodeJS.Timeout | undefined
/** Last hover told to the page, so a still cursor does not spam it. */
let pointerHot = false
/** Whether the window is currently taking clicks. */
let pointerCapture = false

export function installLyrics(): void {
  if (installed)
    return
  installed = true
  placement = readLyricPlacement()

  app.on('before-quit', () => {
    quitting = true
  })

  ipcMain.on(LYRICS_READY, (event) => {
    if (!isLyricsContents(event.sender))
      return
    pageReady = true
    const win = heldWindow('lyrics')
    if (!win)
      return
    // Replay whatever happened while the page was still hydrating: the state
    // and the clock it must paint, then the entrance if it should already be
    // on screen. A page that reloads while the card is up lands here too.
    publish()
    sendClock(win)
    if (pendingPresent) {
      const animate = pendingAnimate
      pendingPresent = false
      pendingAnimate = true
      present(win, animate)
      return
    }
    if (win.isVisible() && !hiding)
      present(win)
  })

  ipcMain.on(LYRICS_SYNC, (event) => {
    if (!isParty(event.sender))
      return
    publish()
  })

  ipcMain.on(LYRICS_TOGGLE, () => {
    toggleLyricsWindow()
  })

  ipcMain.on(LYRICS_HIDE, (event) => {
    if (!isLyricsContents(event.sender))
      return
    concealLyricsWindow()
  })

  ipcMain.on(LYRICS_LOCK, (event, raw: unknown) => {
    if (!isParty(event.sender) || typeof raw !== 'boolean')
      return
    placement = { ...placement, locked: raw }
    writeLyricPlacement(placement)
    const win = heldWindow('lyrics')
    if (win)
      applyLock(win, raw)
    publish()
  })

  ipcMain.on(LYRICS_FONT, (event, raw: unknown) => {
    if (!isLyricsContents(event.sender) || typeof raw !== 'number')
      return
    const fontSize = clampLyricFont(raw)
    if (fontSize === placement.fontSize)
      return
    placement = { ...placement, fontSize }
    writeLyricPlacement(placement)
    const win = heldWindow('lyrics')
    if (win && !win.isDestroyed())
      resizeCard(win, fontSize)
    publish()
  })

  ipcMain.on(LYRICS_CLOCK, (event, raw: unknown) => {
    if (!isPlayerContents(event.sender) || !isLyricClock(raw))
      return
    latest = raw
    const win = heldWindow('lyrics')
    if (win)
      sendClock(win)
  })

  ipcMain.on(LYRICS_PROBE, (event, raw: unknown) => {
    if (!isLyricsContents(event.sender))
      return
    offerBackdropProbes(raw)
  })
}

/** The shortcut's entry point: show the card, or hide it when it is up. */
export function toggleLyricsWindow(): void {
  const win = heldWindow('lyrics')
  const visible = win !== null && win.isVisible()
  // A press during the exit animation is a change of mind: bring it back up.
  if (visible && !hiding) {
    concealLyricsWindow()
    return
  }
  // Nothing on screen yet and a second press arrived: the listener toggled the
  // still-loading card back off.
  if (!visible && !hiding && pendingPresent) {
    pendingPresent = false
    publish()
    return
  }
  const reversed = cancelHide()
  pendingPresent = false
  request(ensureLyricsWindow(), !visible || reversed)
}

/**
 * Fades the card out, then hides the window.
 *
 * A hidden renderer stops painting, so the window cannot animate itself away —
 * the hide waits out the exit tween the renderer plays on `LYRICS_HIDDEN`. The
 * timer is the safety net for a renderer that is already gone.
 */
export function concealLyricsWindow(): void {
  const win = heldWindow('lyrics')
  pendingPresent = false
  if (!win || !win.isVisible() || hiding)
    return
  hiding = true
  stopPointer(win)
  restBackdrop()
  publish()
  if (!win.webContents.isDestroyed())
    win.webContents.send(LYRICS_HIDDEN)
  hideTimer = setTimeout(() => finishHide(win), EXIT_MS)
}

function finishHide(win: BrowserWindow): void {
  hideTimer = undefined
  hiding = false
  if (win.isDestroyed() || !win.isVisible())
    return
  win.hide()
  // A hidden topmost window can still paint over the lock screen on macOS.
  win.setAlwaysOnTop(false)
  publish()
}

/** Stops a running exit tween's hide. Returns true when one was in flight. */
function cancelHide(): boolean {
  const was = hiding
  if (hideTimer !== undefined) {
    clearTimeout(hideTimer)
    hideTimer = undefined
  }
  hiding = false
  return was
}

function ensureLyricsWindow(): BrowserWindow {
  const existing = heldWindow('lyrics')
  if (existing)
    return existing

  const bounds = restoredBounds()
  const win = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    title: 'QuickPlay',
    // The card's rounded corners are transparent pixels.
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    // Dragging is the CSS region on the card, which needs the window movable.
    // The edges stay fixed: the type size is the control, not a window resize.
    movable: true,
    skipTaskbar: true,
    autoHideMenuBar: true,
    useContentSize: true,
    roundedCorners: false,
    // macOS draws the window shadow from the painted alpha channel. On a clear
    // card that shadow wraps every glyph, which reads as a black outline around
    // the words. A locked card is clear by design, and the unhovered card is
    // clear too, so the shadow is off: the type stands on its own.
    hasShadow: false,
    webPreferences: {
      ...webPreferences('lyrics'),
      // The fill runs on animation frames. A throttled hidden-then-shown panel
      // would stall the sweep until the listener clicked it.
      backgroundThrottling: false,
    },
    ...(process.platform === 'darwin'
      ? {
          type: 'panel' as const,
          hiddenInMissionControl: true,
          acceptFirstMouse: true,
        }
      : {}),
    ...(process.platform === 'win32'
      ? {
          type: 'toolbar' as const,
          thickFrame: false,
        }
      : {}),
  })

  attachLyrics(win)
  applyLock(win, placement.locked)

  win.on('moved', () => {
    if (win.isDestroyed())
      return
    const next = win.getContentBounds()
    placement = { ...placement, x: next.x, y: next.y }
    writeLyricPlacement(placement)
    nudgeBackdrop()
  })

  // A reload throws the page state away, so the handshake has to be given up on
  // too; the fresh page will send `LYRICS_READY` again and get the clock back.
  win.webContents.on('did-start-loading', () => {
    pageReady = false
  })

  win.on('close', (event) => {
    if (quitting)
      return
    event.preventDefault()
    concealLyricsWindow()
  })

  loadRenderer(win, '/lyrics', false)
  return win
}

/** Shows the card once the page can listen, or marks the request as pending. */
function request(win: BrowserWindow, animate = true): void {
  if (win.isDestroyed())
    return
  if (pageReady && isReady(win)) {
    pendingPresent = false
    present(win, animate)
    return
  }
  pendingPresent = true
  pendingAnimate = animate
  publish()
}

function present(win: BrowserWindow, animate = true): void {
  if (win.isDestroyed())
    return
  // The level comes first. macOS clamps a lower-level window to the work area
  // as it is shown, so a card kept over the menu bar would be pushed back down
  // before the bounds were even read.
  win.setAlwaysOnTop(true, CARD_LEVEL)
  // Keep the listener's origin. A show that recentred the card would undo the
  // drag they just did. Only a window that has never been placed gets a default.
  if (!win.isVisible())
    place(win)
  if (!win.isVisible())
    win.showInactive()
  // After show, not before. On macOS a window starts accepting clicks again when
  // it is shown, and a locked card must miss the click that opened it.
  applyLock(win, placement.locked)
  win.moveTop()
  publish()
  sendClock(win)
  startPointer()
  followBackdrop(win)
  if (win.webContents.isDestroyed())
    return
  if (animate)
    win.webContents.send(LYRICS_SHOWN)
}

function sendClock(win: BrowserWindow): void {
  if (!latest || win.isDestroyed() || win.webContents.isDestroyed())
    return
  win.webContents.send(LYRICS_CLOCK, latest)
}

function publish(): void {
  const state: LyricWindowState = {
    open: pendingPresent || (heldWindow('lyrics')?.isVisible() === true && !hiding),
    locked: placement.locked,
    fontSize: placement.fontSize,
  }
  for (const slot of ['player', 'lyrics'] as const) {
    const win = heldWindow(slot)
    if (!win || win.isDestroyed() || win.webContents.isDestroyed())
      continue
    win.webContents.send(LYRICS_STATE, state)
  }
}

/**
 * Lets clicks fall through until {@link trackPointer} takes them back.
 *
 * Locking clears the remembered capture, or the next sample would think the
 * window was already in the right state and leave a locked card clickable.
 */
function applyLock(win: BrowserWindow, _locked: boolean): void {
  if (win.isDestroyed())
    return
  pointerCapture = false
  win.setIgnoreMouseEvents(true, { forward: true })
}

function startPointer(): void {
  if (pointerTimer === undefined)
    pointerTimer = setInterval(trackPointer, POINTER_MS)
  trackPointer()
}

/** Drops the hover. The page hides the panel and the unlock control. */
function stopPointer(win: BrowserWindow): void {
  if (pointerTimer !== undefined) {
    clearInterval(pointerTimer)
    pointerTimer = undefined
  }
  pointerHot = false
  pointerCapture = false
  if (!win.isDestroyed())
    win.setIgnoreMouseEvents(true, { forward: true })
  sendHover(win, false)
}

/**
 * Shows the chrome when the cursor is on the card, and takes the click back
 * only where a click should land.
 */
function trackPointer(): void {
  const win = heldWindow('lyrics')
  if (!win || win.isDestroyed() || !win.isVisible() || hiding) {
    if (win && !win.isDestroyed())
      stopPointer(win)
    else if (pointerTimer !== undefined) {
      clearInterval(pointerTimer)
      pointerTimer = undefined
    }
    return
  }
  const cursor = screen.getCursorScreenPoint()
  const bounds = win.getContentBounds()
  const inside = contains(bounds, cursor)
  const overUnlock = placement.locked && contains(unlockBounds(bounds), cursor)
  setCapture(win, inside && (!placement.locked || overUnlock))
  if (inside === pointerHot)
    return
  pointerHot = inside
  sendHover(win, inside)
}

function setCapture(win: BrowserWindow, capture: boolean): void {
  if (pointerCapture === capture || win.isDestroyed())
    return
  pointerCapture = capture
  if (!capture) {
    win.setIgnoreMouseEvents(true, { forward: true })
    return
  }
  // On macOS a window that was ignoring the mouse keeps doing so until the
  // flag is cleared while the cursor is already over it. Setting it twice
  // makes the click that follows actually land on the unlock control.
  if (process.platform === 'darwin')
    win.setIgnoreMouseEvents(true, { forward: true })
  win.setIgnoreMouseEvents(false)
}

/** Where the unlock button is, in screen pixels, with room around the icon. */
function unlockBounds(bounds: Electron.Rectangle): Electron.Rectangle {
  const size = UNLOCK_SIZE + UNLOCK_SLOP * 2
  return {
    x: Math.round(bounds.x + (bounds.width - UNLOCK_SIZE) / 2 - UNLOCK_SLOP),
    y: bounds.y + UNLOCK_TOP - UNLOCK_SLOP,
    width: size,
    height: size,
  }
}

function contains(box: Electron.Rectangle, point: Electron.Point): boolean {
  return point.x >= box.x && point.x < box.x + box.width
    && point.y >= box.y && point.y < box.y + box.height
}

function sendHover(win: BrowserWindow, hot: boolean): void {
  if (win.isDestroyed() || win.webContents.isDestroyed())
    return
  win.webContents.send(LYRICS_HOVER, hot)
}

/**
 * Grows or shrinks the card with the type size.
 *
 * The top-left stays put, so changing the size does not also slide the card
 * out from under the pointer. A short display clamps the height and, if the
 * card would leave the screen, shifts it up rather than clipping the line.
 */
function resizeCard(win: BrowserWindow, fontSize: number): void {
  const bounds = win.getContentBounds()
  const area = areaFor(bounds)
  const height = fittedHeight(fontSize, area.height)
  if (height === bounds.height)
    return
  const origin = clampOrigin(bounds, { width: bounds.width, height }, area, EDGE_MARGIN)
  win.setContentBounds({ ...bounds, y: origin.y, height }, false)
}

/** Chrome plus the current line and its translation, in the page's own ems. */
function heightFor(fontSize: number): number {
  // The bar (40), then the line box (1.42em, tall enough for this face's
  // ascenders), the 0.16em gap, and the 0.5em translation at 1.4 leading.
  // The last 20px is breathing room so a rounded glyph never touches an edge.
  return Math.round(76 + fontSize * 2.62)
}

function fittedHeight(fontSize: number, areaHeight: number): number {
  const wanted = heightFor(fontSize)
  const room = Math.max(160, areaHeight - EDGE_MARGIN)
  return Math.min(wanted, room)
}

/**
 * The region a display lends the card.
 *
 * The top of the display, not the top of the work area: the card may be parked
 * over the menu bar, and clamping to the work area is what used to make a drag
 * onto the bar snap back.
 */
function areaFor(bounds: Electron.Rectangle): Electron.Rectangle {
  const display = bestDisplay(bounds, screen.getAllDisplays()) ?? screen.getDisplayMatching(bounds)
  return cardArea(display.bounds, display.workArea)
}

function restoredBounds(): Electron.Rectangle {
  const saved = savedBounds()
  if (saved)
    return saved
  return defaultBounds()
}

/** The listener's origin, when it still lands on a display. */
function savedBounds(): Electron.Rectangle | null {
  if (placement.x === null || placement.y === null)
    return null
  // The origin alone is the hint, not a box to intersect: a card left over the
  // menu bar or half off a screen edge has a top-left outside the work area it
  // still belongs to. `getDisplayNearestPoint` takes any screen coordinate, and
  // the card is re-fitted to whatever display that is.
  const display = screen.getDisplayNearestPoint({ x: placement.x, y: placement.y })
  return fit(placement.x, placement.y, cardArea(display.bounds, display.workArea))
}

/** Upper centre of the display under the pointer, clear of the capsule at the bottom. */
function defaultBounds(): Electron.Rectangle {
  const cursor = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(cursor)
  const area = cardArea(display.bounds, display.workArea)
  const width = fittedWidth(area.width)
  const x = Math.round(area.x + (area.width - width) / 2)
  const y = Math.round(area.y + area.height * 0.18)
  return fit(x, y, area)
}

function place(win: BrowserWindow): void {
  const saved = savedBounds()
  const next = saved ?? defaultBounds()
  win.setContentBounds(next, false)
}

function fit(x: number, y: number, area: Electron.Rectangle): Electron.Rectangle {
  const width = fittedWidth(area.width)
  const height = fittedHeight(placement.fontSize, area.height)
  const origin = clampOrigin({ x, y }, { width, height }, area, EDGE_MARGIN)
  return {
    x: origin.x,
    y: origin.y,
    width,
    height,
  }
}

function fittedWidth(areaWidth: number): number {
  return Math.min(CARD_WIDTH, Math.max(380, areaWidth - EDGE_MARGIN * 2))
}

function isReady(win: BrowserWindow): boolean {
  return !win.webContents.isLoadingMainFrame() && win.webContents.getURL() !== ''
}

function isLyricsContents(contents: WebContents): boolean {
  const win = heldWindow('lyrics')
  return win !== null && win.webContents === contents
}

function isPlayerContents(contents: WebContents): boolean {
  const win = heldWindow('player')
  return win !== null && win.webContents === contents
}

/** The capsule and the overlay are the only windows that may change the lock. */
function isParty(contents: WebContents): boolean {
  return isLyricsContents(contents) || isPlayerContents(contents)
}
