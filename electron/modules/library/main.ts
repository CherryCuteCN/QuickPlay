/**
 * The library panel window.
 *
 * A tall sheet that docks to one screen edge and slides in from it. Two facts
 * shape everything below:
 *
 * - **The edge is a setting, not a property of this window.** The listener picks
 *   left or right, so the window reads the saved side every time it is placed
 *   rather than remembering one. A change while the panel is up carries the
 *   window across in one eased pass, so the control does something the listener
 *   can see instead of silently describing a future state.
 * - **The window is exactly the panel.** Nothing transparent surrounds it, so a
 *   click aimed at the app behind is not swallowed, and the slide is a window
 *   move rather than a transform the host would clip.
 *
 * It is its own renderer for the same reason the capsule is: the shelf has to
 * stay mounted while hidden, so opening it again is instant and its scroll
 * position and loaded pages survive.
 */

import { handleDesktopRequest, onDesktopMessage } from '../host/ipc.js'
import { app, BrowserWindow, screen, systemPreferences, type WebContents } from 'electron'
import { MAC_VIBRANCY } from '../chrome/main.js'
import {
  isLibraryPageRequest,
  isLibraryProviderId,
  isLibrarySide,
  LIBRARY_MAX_PAGE,
  LIBRARY_PAGE_SIZE,
  LIBRARY_PROVIDER_PATTERN,
  LIBRARY_ID_PATTERN,
  libraryView,
  type LibraryPageRequest,
  type LibrarySide,
  type LibraryView,
} from '../../../shared/library.js'
import { loadRenderer } from '../host/load.js'
import {
  LIBRARY_HIDDEN,
  LIBRARY_HIDE,
  LIBRARY_PAGE,
  LIBRARY_PLAYLIST,
  LIBRARY_PROVIDER_WRITE,
  LIBRARY_READY,
  LIBRARY_SETTINGS,
  LIBRARY_SHOWN,
  LIBRARY_SIDE_WRITE,
  LIBRARY_STATE,
  LIBRARY_TOGGLE,
  LIBRARY_VIEW_WRITE,
} from './contract.js'
import { readPage, readPlaylist } from './resolve.js'
import { readLibrarySettings, writeLibrarySettings } from './store.js'
import { attachLibrary, heldWindow, webPreferences } from '../windows/registry.js'

/** The sheet's width. A list, not a page: wide enough for title + artist + clock. */
const PANEL_WIDTH = 420
/** Breathing room between the sheet and the screen edges. */
const EDGE_MARGIN = 12
/**
 * The entrance travels the panel's whole width, from fully outside the screen.
 *
 * A short nudge is not enough: the sheet then simply appears where it belongs,
 * which reads as a pop rather than as a panel entering from the edge it lives on.
 * Starting clear of the screen makes the direction unmistakable whatever the
 * display size.
 */
const ENTRANCE_MS = 260
/**
 * The exit is quicker than the entrance: it is a dismissal, not an arrival.
 *
 * It also does not travel. The sheet fades where it stands, because moving this
 * window is what used to make it strobe: the panel is vibrancy plus rounded
 * corners plus a system shadow, and AppKit re-samples the desktop behind it for
 * every frame of a move. Sliding it fully off the screen made that re-sample
 * window shrink frame by frame, so the sheet flickered for the whole slide.
 * Opacity is composited once, so a fade cannot reproduce that.
 */
const EXIT_MS = 200
/** A side switch crosses most of the display, so it gets its own, calmer timing. */
const FLIP_MS = 320
/** One animation step. 60Hz — anything coarser reads as a stutter on a full-width slide. */
const FRAME_MS = 16
/**
 * The tallest the sheet may be, as a fraction of the work area.
 *
 * Full height reads as a sidebar (which is what it is), but the very top and
 * bottom stay clear of the menu bar and the Dock so the panel never fights the
 * system chrome for the same pixels.
 */
const HEIGHT_RATIO = 0.82

let installed = false
/** A show request that arrived before the page could listen. */
let pendingPresent = false
/** Whether that pending show should still play the entrance. */
let pendingAnimate = true
/** Whether the page has mounted and registered its handlers. */
let pageReady = false
/** Set while the sheet is animating out, so a second press can reverse it. */
let hiding = false
let hideTimer: NodeJS.Timeout | undefined
/**
 * Which window tween owns the current frame loop.
 *
 * Only one may drive at a time: an entrance interrupted by a side switch, or a
 * switch interrupted by a conceal, must not leave two loops fighting over the
 * same rectangle.
 */
let tweenToken = 0
/**
 * The same guard for the opacity loop, kept separate from {@link tweenToken}.
 *
 * A dismissal fades the window where it stands, so it stops the geometry loop
 * without the fade being stopped in turn — sharing one token would make the
 * conceal cancel its own fade on the first tick.
 */
let fadeToken = 0
let quitting = false

export function installLibrary(): void {
  if (installed)
    return
  installed = true

  app.on('before-quit', () => {
    quitting = true
  })

  handleDesktopRequest(LIBRARY_PAGE, async (_event, raw: unknown) => {
    const request = parsePageRequest(raw)
    if (!request)
      return null
    return readPage(request)
  })

  handleDesktopRequest(LIBRARY_PLAYLIST, async (_event, rawProvider: unknown, rawId: unknown, rawPage: unknown) => {
    if (typeof rawProvider !== 'string' || !LIBRARY_PROVIDER_PATTERN.test(rawProvider))
      return null
    if (typeof rawId !== 'string' || !LIBRARY_ID_PATTERN.test(rawId))
      return null
    const page = typeof rawPage === 'number' && Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= LIBRARY_MAX_PAGE
      ? rawPage
      : 1
    return readPlaylist(rawProvider, rawId, page)
  })

  handleDesktopRequest(LIBRARY_SETTINGS, () => readLibrarySettings())

  handleDesktopRequest(LIBRARY_SIDE_WRITE, (_event, raw: unknown) => {
    const current = readLibrarySettings()
    if (!isLibrarySide(raw))
      return current
    const settings = { ...current, side: raw }
    writeLibrarySettings(settings)
    // Every surface that paints the setting hears about it, so a settings page
    // and the panel's own handle never disagree.
    broadcastState()
    // A panel that is up moves now. Leaving it on the old edge would make the
    // control look inert and force the listener to reopen the sheet to see what
    // it did.
    const win = heldWindow('library')
    if (win && !win.isDestroyed() && win.isVisible() && !hiding)
      slideSide(win)
    return settings
  })

  handleDesktopRequest(LIBRARY_PROVIDER_WRITE, (_event, raw: unknown) => {
    const current = readLibrarySettings()
    if (!isLibraryProviderId(raw))
      return current
    const settings = { ...current, provider: raw }
    writeLibrarySettings(settings)
    // The panel reloads its shelves off this broadcast: the platform is what the
    // whole sheet is showing, so the switch has to reach the list, not just the
    // saved file.
    broadcastState()
    return settings
  })

  /**
   * Records where the sheet was left off.
   *
   * Deliberately silent: the caller *is* the sheet, and it has already moved.
   * Broadcasting this back would be the sheet answering its own echo — and any
   * surface that reacted to it would then fight the listener's next click. The
   * settings page does not paint the view, so nothing else needs to hear it.
   */
  handleDesktopRequest(LIBRARY_VIEW_WRITE, (_event, raw: unknown) => {
    const current = readLibrarySettings()
    const view: LibraryView = libraryView(raw)
    writeLibrarySettings({ ...current, view })
    return view
  })

  onDesktopMessage(LIBRARY_TOGGLE, () => {
    toggleLibraryWindow()
  })

  onDesktopMessage(LIBRARY_HIDE, (event) => {
    if (!isLibraryContents(event.sender))
      return
    concealLibraryWindow()
  })

  onDesktopMessage(LIBRARY_READY, (event) => {
    if (!isLibraryContents(event.sender))
      return
    pageReady = true
    const win = heldWindow('library')
    if (!win)
      return
    broadcastState()
    if (pendingPresent) {
      const animate = pendingAnimate
      pendingPresent = false
      pendingAnimate = true
      present(win, animate)
      return
    }
    if (win.isVisible() && !hiding)
      present(win, false)
  })
}

/** The shortcut's entry point: show the sheet, or hide it when it is up. */
export function toggleLibraryWindow(): void {
  const win = heldWindow('library')
  const visible = win !== null && win.isVisible()
  if (visible && !hiding) {
    concealLibraryWindow()
    return
  }
  if (!visible && !hiding && pendingPresent) {
    pendingPresent = false
    return
  }
  const reversed = cancelHide()
  pendingPresent = false
  request(ensureLibraryWindow(), !visible || reversed)
}

/**
 * Fades the sheet out where it stands, then hides the window.
 *
 * Deliberately not a slide. The entrance moves the window because a panel has to
 * arrive from its edge, but the exit must not: a vibrancy window with rounded
 * corners and a system shadow is re-composited by AppKit on every frame it
 * moves, and sliding it off the screen shrinks the sampled backdrop frame by
 * frame — the sheet strobes for the length of the slide. Opacity is one
 * composite, so the dismissal fades and nothing is re-sampled.
 *
 * A hidden renderer stops painting, so the hide waits out the fade.
 */
export function concealLibraryWindow(): void {
  const win = heldWindow('library')
  pendingPresent = false
  if (!win || !win.isVisible() || hiding)
    return
  hiding = true
  // An entrance or a side switch in flight is finished by the exit, not raced by it.
  tweenToken += 1
  if (!win.webContents.isDestroyed())
    win.webContents.send(LIBRARY_HIDDEN)
  const reduced = isMotionReduced()
  if (!reduced)
    fadeOut(win, EXIT_MS)
  hideTimer = setTimeout(() => finishHide(win), reduced ? 0 : EXIT_MS)
}

function finishHide(win: BrowserWindow): void {
  hideTimer = undefined
  hiding = false
  // Any tween still running belongs to the window that is going away.
  tweenToken += 1
  fadeToken += 1
  if (win.isDestroyed() || !win.isVisible())
    return
  win.hide()
  // Opacity is per-window state: a hidden sheet that kept the faded value would
  // come back invisible, so it is restored for the next entrance.
  setWindowOpacity(win, 1)
  // A hidden topmost window can still paint over the lock screen on macOS.
  win.setAlwaysOnTop(false)
}

/**
 * Lowers the window's alpha to zero over `duration`.
 *
 * `setOpacity` rather than a page-side CSS fade: the sheet *is* the window, and
 * the native vibrancy layer is not part of the page, so a CSS transition would
 * fade the content while the blur stayed opaque — a ghost sheet hanging over the
 * desktop. Window opacity takes the blur with it.
 *
 * The final frame is set to exactly zero instead of trusting the last scheduled
 * tick: a slow frame could otherwise leave a few percent of the sheet visible
 * until the hide lands.
 */
function fadeOut(win: BrowserWindow, duration: number): void {
  const token = ++fadeToken
  const started = Date.now()
  const step = (): void => {
    if (token !== fadeToken || win.isDestroyed() || !win.isVisible())
      return
    const progress = Math.min(1, (Date.now() - started) / duration)
    // Ease-in: a dismissal starts moving immediately instead of lingering.
    setWindowOpacity(win, 1 - progress ** 2)
    if (progress < 1)
      setTimeout(step, FRAME_MS)
  }
  step()
}

/**
 * Applies a window opacity, ignoring platforms that cannot.
 *
 * `setOpacity` is a no-op on Linux, where the sheet simply disappears — the
 * trade the platform already makes for the search palette and the capsule.
 */
function setWindowOpacity(win: BrowserWindow, opacity: number): void {
  if (win.isDestroyed())
    return
  win.setOpacity(Math.min(1, Math.max(0, opacity)))
}

function cancelHide(): boolean {
  const was = hiding
  if (hideTimer !== undefined) {
    clearTimeout(hideTimer)
    hideTimer = undefined
  }
  // A fade in flight is stopped, and the sheet goes back to opaque: the window
  // kept whatever alpha it had reached, so reversing a dismissal would otherwise
  // bring back a half-transparent panel.
  fadeToken += 1
  hiding = false
  const win = heldWindow('library')
  if (win && !win.isDestroyed() && win.isVisible())
    setWindowOpacity(win, 1)
  return was
}

function ensureLibraryWindow(): BrowserWindow {
  const existing = heldWindow('library')
  if (existing)
    return existing

  const win = new BrowserWindow({
    width: PANEL_WIDTH,
    height: defaultHeight(),
    show: false,
    frame: false,
    title: 'QuickPlay',
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    movable: false,
    skipTaskbar: true,
    roundedCorners: true,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    useContentSize: true,
    // No `transparent`: a clear window background makes AppKit drop the shadow
    // and the hairline along the rounded corners, which is what makes the sheet
    // read as a floating panel. Vibrancy / acrylic already blurs the desktop.
    ...(process.platform === 'darwin'
      ? {
          type: 'panel' as const,
          vibrancy: MAC_VIBRANCY,
          visualEffectState: 'active' as const,
          hiddenInMissionControl: true,
          acceptFirstMouse: true,
          hasShadow: true,
        }
      : {}),
    ...(process.platform === 'win32'
      ? {
          type: 'toolbar',
          thickFrame: false,
          hasShadow: false,
          backgroundMaterial: 'acrylic' as const,
        }
      : {}),
    ...(process.platform === 'linux' ? { hasShadow: true } : {}),
    webPreferences: webPreferences('library'),
  })

  attachLibrary(win)
  if (process.platform === 'darwin')
    win.setWindowButtonVisibility(false)

  win.webContents.on('did-start-loading', () => {
    pageReady = false
  })

  win.on('close', (event) => {
    if (quitting)
      return
    event.preventDefault()
    concealLibraryWindow()
  })

  loadRenderer(win, '/library', false)
  return win
}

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
}

function present(win: BrowserWindow, animate = true): void {
  if (win.isDestroyed())
    return
  const target = targetBounds(win)
  const side = readLibrarySettings().side
  const enter = animate && !isMotionReduced()
  // A fresh entrance starts clear of the screen, so the sheet travels in from the
  // edge it lives on. A sheet that is already up — a reversed exit, a reload while
  // visible — keeps travelling from where it is; sending it outside again would
  // make it blink away and come back.
  const fresh = !win.isVisible()
  const from = fresh
    ? (enter ? offscreen(target, side) : target)
    : win.getContentBounds()
  win.setAlwaysOnTop(true, 'floating')
  // A dismissal lowers the window's alpha; anything that arrives here has to be
  // fully opaque again or the sheet would come back as a ghost of itself.
  setWindowOpacity(win, 1)
  win.setContentBounds(from, false)
  if (fresh)
    win.showInactive()
  win.moveTop()
  if (enter)
    tween(win, from, target, ENTRANCE_MS)
  else
    win.setContentBounds(target, false)
  if (!win.webContents.isDestroyed())
    win.webContents.send(LIBRARY_SHOWN)
}

/**
 * Carries a visible sheet to its other edge.
 *
 * The whole point of the handle: a control that only records a preference for
 * the next open reads as broken while the panel is up. The window crosses in one
 * eased pass so the answer to "where did it go?" is on screen, not in a setting.
 */
function slideSide(win: BrowserWindow): void {
  const target = targetBounds(win)
  const current = win.getContentBounds()
  if (current.x === target.x || isMotionReduced()) {
    win.setContentBounds(target, false)
    return
  }
  tween(win, current, target, FLIP_MS)
}

/** Fully outside the display, on the edge the sheet is about to arrive from. */
function offscreen(target: Electron.Rectangle, side: LibrarySide): Electron.Rectangle {
  const x = side === 'left'
    ? target.x - target.width - EDGE_MARGIN
    : target.x + target.width + EDGE_MARGIN
  return { ...target, x: Math.round(x) }
}

/**
 * Eases a window from one rectangle to another.
 *
 * A main-process tween rather than GSAP in the page: the sheet *is* the window, so
 * a page transform would be clipped by the window the moment it moved.
 *
 * `from` is applied again as the first frame: ordering a window in can nudge its
 * frame, and starting from wherever the platform actually put it would swallow
 * the whole entrance. A newer call, or a conceal, takes the token and the old
 * loop stops on its next tick — nothing gets pushed around after its move ended.
 */
function tween(win: BrowserWindow, from: Electron.Rectangle, to: Electron.Rectangle, duration: number): void {
  const token = ++tweenToken
  const started = Date.now()
  win.setContentBounds(from, false)
  const step = (): void => {
    if (token !== tweenToken || win.isDestroyed() || !win.isVisible())
      return
    const progress = Math.min(1, (Date.now() - started) / duration)
    // Ease-out: the sheet decelerates into place instead of stopping dead.
    const eased = 1 - (1 - progress) ** 3
    win.setContentBounds({
      x: Math.round(from.x + (to.x - from.x) * eased),
      y: Math.round(from.y + (to.y - from.y) * eased),
      width: to.width,
      height: to.height,
    }, false)
    if (progress < 1)
      setTimeout(step, FRAME_MS)
  }
  step()
}

/**
 * Where the sheet belongs on the display under the pointer.
 *
 * Vertical placement is centred on the work area and horizontal placement is the
 * saved edge. The height is the sidebar's fixed fraction of the work area
 * {@link clampHeight} already capped in `defaultHeight`.
 */
function targetBounds(win: BrowserWindow): Electron.Rectangle {
  const cursor = screen.getCursorScreenPoint()
  // A sheet that is up stays on the display it is parked on. One that is hidden,
  // or already sliding away, has no trustworthy rectangle left to match — half of
  // it is off the screen — so the pointer picks the display instead.
  const area = win.isVisible() && !hiding
    ? screen.getDisplayMatching(win.getContentBounds()).workArea
    : screen.getDisplayNearestPoint(cursor).workArea
  const width = Math.min(PANEL_WIDTH, Math.max(320, area.width - EDGE_MARGIN * 2))
  const height = defaultHeight()
  const side = readLibrarySettings().side
  const x = side === 'left'
    ? area.x + EDGE_MARGIN
    : area.x + area.width - width - EDGE_MARGIN
  const y = Math.round(area.y + (area.height - height) / 2)
  return { x: Math.round(x), y, width, height }
}

function clampHeight(value: number, areaHeight: number): number {
  const cap = Math.round(areaHeight * HEIGHT_RATIO)
  return Math.min(Math.max(360, value), Math.max(360, cap))
}

function defaultHeight(): number {
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  return clampHeight(Math.round(area.height * HEIGHT_RATIO), area.height)
}

/** Tells panels and settings the current side, so both repaint from one source. */
function broadcastState(): void {
  const settings = readLibrarySettings()
  for (const slot of ['library', 'settings'] as const) {
    const win = heldWindow(slot)
    if (!win || win.isDestroyed() || win.webContents.isDestroyed())
      continue
    win.webContents.send(LIBRARY_STATE, settings)
  }
}

function parsePageRequest(raw: unknown): LibraryPageRequest | null {
  if (!isLibraryPageRequest(raw))
    return null
  return {
    provider: raw.provider,
    section: raw.section,
    page: Math.min(Math.max(1, raw.page), LIBRARY_MAX_PAGE),
    limit: Math.min(Math.max(1, raw.limit), LIBRARY_PAGE_SIZE),
  }
}

function isReady(win: BrowserWindow): boolean {
  return !win.webContents.isLoadingMainFrame() && win.webContents.getURL() !== ''
}

function isLibraryContents(contents: WebContents): boolean {
  const win = heldWindow('library')
  return win !== null && win.webContents === contents
}

/**
 * Whether the system asked for reduced motion.
 *
 * The main process has no media query, so this asks the platform: macOS reports
 * it as a user default, and on the other platforms the slide is short enough
 * that the OS-level preference is not worth a second native API. A missing key
 * means "no preference", which is the normal case.
 */
function isMotionReduced(): boolean {
  if (process.platform !== 'darwin')
    return false
  try {
    return systemPreferences.getUserDefault('reduceMotion', 'boolean') === true
  }
  catch {
    return false
  }
}
