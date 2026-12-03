/**
 * Player capsule window.
 *
 * A small always-on-top pill that drops in above the Dock (macOS) or the taskbar
 * (Windows) when its shortcut fires. It is a renderer of its own, which is what
 * keeps playback alive while the capsule is hidden — the audio element must not
 * die because the surface went away.
 *
 * Shape and material: the window is exactly the pill, so nothing transparent
 * surrounds it and no click aimed at the Dock is swallowed. Native vibrancy and
 * acrylic cannot follow a capsule outline (they fill the whole window rectangle
 * and would leak a frosted box around the rounded shape), so the fill is painted
 * in CSS instead — opaque, see `app/assets/css/player.css`. A translucent fill
 * lets the app behind show through and, on macOS, drops clicks on those pixels.
 */

import { onDesktopMessage } from '../host/ipc.js'
import { app, BrowserWindow, screen, type WebContents } from 'electron'
import { isPlayPayload, type PlayPayload } from '../../../shared/player.js'
import { loadRenderer } from '../host/load.js'
import { recordPlay } from '../library/journal.js'
import {
  PLAYER_FOLLOW,
  PLAYER_HIDDEN,
  PLAYER_HIDE,
  PLAYER_PLAY,
  PLAYER_READY,
  PLAYER_RESIZE,
  PLAYER_SHOWN,
  PLAYER_TRACK,
} from '../player/contract.js'
import { attachCapsule, heldWindow, webPreferences } from './registry.js'

/** The pill's size. The window is exactly this, so no transparent gutter can
 *  swallow clicks meant for the Dock or the app behind it. Height = 2px border +
 *  12px row padding + 44px cover + 22px bottom lane for the seek bar, plus a few
 *  px of slack. The paddings are in `app/assets/css/player.css`.
 *
 *  Width is set by the copy column, not the artwork: the transport cluster is a
 *  fixed ~220px (previous, play, next, play mode, volume, lyrics, and the hide
 *  button), and the source and level tags share the title line. A 420px pill
 *  left the artist line barely the clock, and the volume button took another
 *  30px off the copy column, so 632px keeps that line a readable run while
 *  still reading as a capsule rather than a bar. */
const CAPSULE_WIDTH = 632
const CAPSULE_HEIGHT = 84
/**
 * How tall the capsule may become with the quality sheet open.
 *
 * QQ lists seven tiers, from the tape master down to the low AAC rung, plus the
 * sheet header. 300px only uncovered the top four and the capsule's overflow
 * clipped the rest, so those rows could not be selected. The cap still keeps
 * the pill off the Dock: a shorter display clamps to the work area, and the
 * tier list scrolls inside that clamp instead of losing rows.
 */
const CAPSULE_SHEET_HEIGHT = 480
/** Breathing room between the pill and the work-area edge. */
const EDGE_MARGIN = 14
/** Must match the exit tween in `app/pages/player.vue`. */
const EXIT_MS = 180

let installed = false
/** The song the capsule is on. Kept across hides, so reopening shows it again. */
let current: PlayPayload | null = null
/** A show request that arrived before the page could listen. */
let pendingPresent = false
/** Whether that pending show should still play the entrance. */
let pendingAnimate = true
/** Whether the page has mounted and registered its handlers. */
let pageReady = false
/** Set while the pill is animating out, so a second press can reverse it. */
let hiding = false
let hideTimer: NodeJS.Timeout | undefined
let quitting = false

export function installPlayer(): void {
  if (installed)
    return
  installed = true

  app.on('before-quit', () => {
    quitting = true
  })

  onDesktopMessage(PLAYER_READY, (event) => {
    if (!isPlayerContents(event.sender))
      return
    pageReady = true
    const win = heldWindow('player')
    if (!win)
      return
    // Replay whatever happened while the page was still hydrating: the song it
    // must show, then the entrance if it should already be on screen. A page
    // that reloads while the capsule is up lands here too, which is why the
    // visible case also replays the entrance instead of waiting for a new press.
    sendTrack(win)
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

  onDesktopMessage(PLAYER_PLAY, (_event, raw: unknown) => {
    if (!isPlayPayload(raw))
      return
    current = raw
    // Every playback in the app starts here — the palette, the library sheet, a
    // future surface — so this is the only place the host's play journal has to
    // know about. The sheet's "recent" shelf reads it back.
    recordPlay({
      provider: raw.provider,
      id: raw.id,
      name: raw.name,
      artist: raw.artist,
      album: raw.album,
      duration: raw.duration,
      artwork: raw.artwork,
      membership: raw.membership ?? 'free',
    })
    // A pick is a change of song, not a request to surface the pill. The capsule
    // is a manual surface — its shortcut and the tray menu are the only things
    // that bring it on screen — so this pushes the new track through and stops
    // there. The renderer still has to exist to own the audio element, so it is
    // created when missing; it stays hidden until the listener asks for it. A
    // pill already on screen simply repaints, and one caught mid-exit is left
    // alone rather than yanked back.
    sendTrack(ensurePlayerWindow())
  })

  onDesktopMessage(PLAYER_HIDE, (event) => {
    if (!isPlayerContents(event.sender))
      return
    concealPlayerWindow()
  })

  /**
   * The capsule moved on to another song by itself.
   *
   * Only the copy the host replays is replaced: `current` is what a reload or a
   * re-show is answered with, so it has to name the track that is actually
   * playing. The play journal is deliberately not touched — that records what the
   * listener chose, and a song that merely came next is not a choice.
   */
  onDesktopMessage(PLAYER_FOLLOW, (event, raw: unknown) => {
    if (!isPlayerContents(event.sender) || !isPlayPayload(raw))
      return
    current = raw
  })

  onDesktopMessage(PLAYER_RESIZE, (event, raw: unknown) => {
    if (!isPlayerContents(event.sender) || typeof raw !== 'number' || !Number.isFinite(raw))
      return
    const win = heldWindow('player')
    if (!win || win.isDestroyed() || !win.isVisible())
      return
    resizeCapsule(win, raw)
  })
}

/** The shortcut's entry point: show the capsule, or hide it when it is up. */
export function togglePlayerWindow(): void {
  const win = heldWindow('player')
  const visible = win !== null && win.isVisible()
  // A press during the exit animation is a change of mind: bring it back up.
  if (visible && !hiding) {
    concealPlayerWindow()
    return
  }
  // Nothing on screen yet and a second press arrived: the listener toggled the
  // still-loading capsule back off.
  if (!visible && !hiding && pendingPresent) {
    pendingPresent = false
    return
  }
  const reversed = cancelHide()
  pendingPresent = false
  request(ensurePlayerWindow(), !visible || reversed)
}

/**
 * Shows the capsule if it is not already up.
 *
 * The idempotent half of {@link togglePlayerWindow}, for a caller that means
 * "put this on screen" rather than "flip it" — a notification click, where a
 * listener who already has the pill open must not have it dismissed.
 */
export function showPlayerWindow(): void {
  const win = heldWindow('player')
  if (win && win.isVisible() && !hiding)
    return
  const reversed = cancelHide()
  pendingPresent = false
  request(ensurePlayerWindow(), !win || !win.isVisible() || reversed)
}

/**
 * Fades the pill out, then hides the window.
 *
 * A hidden renderer stops painting, so the window cannot animate itself away —
 * the hide waits out the exit tween the renderer plays on `PLAYER_HIDDEN`. The
 * timer is the safety net for a renderer that is already gone.
 */
export function concealPlayerWindow(): void {
  const win = heldWindow('player')
  pendingPresent = false
  if (!win || !win.isVisible() || hiding)
    return
  hiding = true
  if (!win.webContents.isDestroyed())
    win.webContents.send(PLAYER_HIDDEN)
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
  // Collapse back to the pill. The page closes its tier sheet on the exit cue,
  // but a renderer that stopped painting before it could report a height would
  // otherwise reopen as a tall empty window.
  const bounds = win.getContentBounds()
  if (bounds.height !== CAPSULE_HEIGHT)
    win.setContentBounds({ ...bounds, height: CAPSULE_HEIGHT }, false)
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

function ensurePlayerWindow(): BrowserWindow {
  const existing = heldWindow('player')
  if (existing)
    return existing

  const win = new BrowserWindow({
    width: CAPSULE_WIDTH,
    height: CAPSULE_HEIGHT,
    show: false,
    frame: false,
    title: 'QuickPlay',
    // The pill's rounded corners are transparent pixels.
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    movable: false,
    skipTaskbar: true,
    autoHideMenuBar: true,
    useContentSize: true,
    // The window *is* the capsule, so the OS must not round or clip it: a system
    // corner radius would cut into the pill's own corners.
    roundedCorners: false,
    // macOS builds the window shadow from the painted alpha channel, so the pill
    // floats over the Dock with its rounded silhouette intact. Windows would draw
    // a rectangular shadow around the transparent window, so it is off there;
    // the border and inner highlight define the edge instead.
    hasShadow: process.platform === 'darwin',
    webPreferences: {
      ...webPreferences('player'),
      // Playback continues while the capsule is hidden; throttled timers would
      // starve the position updates the progress bar runs on.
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
          // A tool window stays out of Alt-Tab and the taskbar, and thickFrame
          // would make the capsule a Snap target.
          type: 'toolbar',
          thickFrame: false,
        }
      : {}),
  })

  attachCapsule(win)

  // A reload throws the page state away, so the handshake has to be given up on
  // too; the fresh page will send `PLAYER_READY` again and get the song back.
  win.webContents.on('did-start-loading', () => {
    pageReady = false
  })

  win.on('close', (event) => {
    if (quitting)
      return
    event.preventDefault()
    concealPlayerWindow()
  })

  loadRenderer(win, '/player', false)
  return win
}

/** Shows the capsule once the page can listen, or marks the request as pending. */
function request(win: BrowserWindow, animate = true): void {
  if (win.isDestroyed())
    return
  if (pageReady && isReady(win)) {
    pendingPresent = false
    present(win, animate)
    return
  }
  // The page is still loading; `PLAYER_READY` replays this once it can listen.
  pendingPresent = true
  pendingAnimate = animate
}

function present(win: BrowserWindow, animate = true): void {
  if (win.isDestroyed())
    return
  place(win)
  win.setAlwaysOnTop(true, 'floating')
  if (!win.isVisible())
    win.showInactive()
  win.moveTop()
  if (win.webContents.isDestroyed())
    return
  if (animate)
    win.webContents.send(PLAYER_SHOWN)
  // Passive surface: it must not steal keyboard focus from whatever the
  // listener is doing. Clicks still land because of `acceptFirstMouse`.
}

function sendTrack(win: BrowserWindow): void {
  if (!current || win.isDestroyed() || win.webContents.isDestroyed())
    return
  win.webContents.send(PLAYER_TRACK, current)
}

/**
 * Grows or shrinks the capsule for the tier sheet.
 *
 * The window is the pill, so the sheet cannot overflow it. The height is
 * clamped to both the sheet cap and the display, and the bottom edge stays put:
 * the pill is anchored to the Dock, so growing upward is the only direction that
 * does not make it jump between the closed and open states.
 */
function resizeCapsule(win: BrowserWindow, requested: number): void {
  const bounds = win.getContentBounds()
  const area = screen.getDisplayMatching(bounds).workArea
  const maxHeight = Math.max(CAPSULE_HEIGHT, Math.min(CAPSULE_SHEET_HEIGHT, area.height - EDGE_MARGIN * 2))
  const height = Math.round(Math.min(Math.max(CAPSULE_HEIGHT, requested), maxHeight))
  if (height === bounds.height)
    return
  // Keep the bottom edge where it is, so the pill grows toward the top of the
  // screen instead of sliding down over the Dock.
  const bottom = bounds.y + bounds.height
  const y = Math.max(area.y, bottom - height)
  win.setContentBounds({ ...bounds, y, height }, false)
}

/** Bottom centre of the display under the pointer, clear of the Dock or taskbar. */
function place(win: BrowserWindow): void {
  const cursor = screen.getCursorScreenPoint()
  const area = screen.getDisplayNearestPoint(cursor).workArea
  // The pill is wider than the search palette so the meta line can breathe, but
  // a narrow display still gets to keep its margins: shrink rather than overflow.
  const width = Math.min(CAPSULE_WIDTH, Math.max(320, area.width - EDGE_MARGIN * 2))
  const height = CAPSULE_HEIGHT
  const x = Math.round(area.x + (area.width - width) / 2)
  const y = Math.round(area.y + area.height - height - EDGE_MARGIN)
  win.setContentBounds({ x, y, width, height }, false)
}

function isReady(win: BrowserWindow): boolean {
  return !win.webContents.isLoadingMainFrame() && win.webContents.getURL() !== ''
}

function isPlayerContents(contents: WebContents): boolean {
  const win = heldWindow('player')
  return win !== null && win.webContents === contents
}
