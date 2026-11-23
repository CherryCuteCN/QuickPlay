import { app, BrowserWindow, screen, type WebContents } from 'electron'
import { MAC_VIBRANCY, syncGlass } from '../chrome/main.js'
import { loadRenderer } from '../host/load.js'
import { SEARCH_RESET, SEARCH_SHOWN } from '../search/contract.js'
import { attachSearchWindow, heldWindow, webPreferences } from './registry.js'

const SEARCH_WIDTH = 720
const SEARCH_MIN_HEIGHT = 54
const SEARCH_MAX_HEIGHT = 760

let contentHeight = SEARCH_MIN_HEIGHT
let pendingPresent = false
let quitting = false
let imeComposing = false
let suppressBlurUntil = 0

export function installSearch(): void {
  app.on('before-quit', () => {
    quitting = true
  })
}

export function toggleSearchWindow(): void {
  const win = heldWindow('search')
  if (win?.isVisible()) {
    pendingPresent = false
    conceal(win)
    return
  }
  // A second press while the page is still loading cancels the open.
  if (pendingPresent) {
    pendingPresent = false
    return
  }
  // Windows pins a window to the virtual desktop it was created on, and
  // Electron's setVisibleOnAllWorkspaces is a no-op there. A new window is
  // created on the desktop the user is looking at, which is also what keeps
  // the palette out of an old Snap group. Build the replacement before
  // destroying the previous one so the process never has zero windows —
  // that would quit the app and take the shortcut with it.
  if (process.platform === 'win32') {
    pendingPresent = true
    const next = createSearchWindow()
    if (win && win !== next && !win.isDestroyed())
      win.destroy()
    return
  }
  if (win && isReady(win)) {
    present(win)
    return
  }
  pendingPresent = true
  if (!win)
    createSearchWindow()
}

export function setSearchImeComposing(active: boolean): void {
  imeComposing = active
}

export function concealSearchWindow(): void {
  const win = heldWindow('search')
  if (!win)
    return
  pendingPresent = false
  conceal(win)
}

export function resizeSearchWindow(height: number): void {
  if (!Number.isFinite(height))
    return
  const win = heldWindow('search')
  const area = win
    ? screen.getDisplayMatching(win.getContentBounds()).workArea
    : screen.getPrimaryDisplay().workArea
  // A hidden palette is only ever the bare field. Its renderer stops repainting
  // once hidden, so a height reported from there is stale and would reopen the
  // window at the size the previous search left behind.
  contentHeight = win && !win.isVisible()
    ? SEARCH_MIN_HEIGHT
    : fitHeight(height, area.height)
  if (!win)
    return
  const current = win.getContentBounds()
  if (current.height === contentHeight)
    return
  const y = Math.max(area.y, Math.min(current.y, area.y + area.height - contentHeight - 8))
  win.setContentBounds({ ...current, y, height: contentHeight }, false)
}

export function isSearchContents(contents: WebContents): boolean {
  const win = heldWindow('search')
  return win !== null && win.webContents === contents
}

function createSearchWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: SEARCH_WIDTH,
    height: contentHeight,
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
    // and the hairline on the rounded corners. Vibrancy / acrylic already
    // blurs the desktop behind the page.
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
          // Tool windows stay out of Alt-Tab, the taskbar, and Snap groups.
          // thickFrame is the border Snap Layouts drag, so the palette never
          // becomes a snap target. Acrylic is the edge instead of a shadow.
          type: 'toolbar',
          thickFrame: false,
          hasShadow: false,
          backgroundMaterial: 'acrylic' as const,
        }
      : {}),
    ...(process.platform === 'linux' ? { hasShadow: true } : {}),
    webPreferences: webPreferences('search'),
  })

  attachSearchWindow(win)
  if (process.platform === 'darwin')
    win.setWindowButtonVisibility(false)

  const finishOpen = () => {
    if (win.isDestroyed())
      return
    syncGlass(win)
    if (!pendingPresent)
      return
    pendingPresent = false
    present(win)
  }
  // ready-to-show fires once. did-finish-load covers a shortcut that arrives
  // again after that paint was skipped because the previous press cancelled.
  win.on('ready-to-show', finishOpen)
  win.webContents.on('did-finish-load', finishOpen)

  win.on('blur', () => {
    if (Date.now() < suppressBlurUntil)
      return
    setTimeout(() => {
      if (win.isDestroyed() || !win.isVisible() || win.isFocused() || imeComposing)
        return
      if (Date.now() < suppressBlurUntil)
        return
      conceal(win)
    }, 80)
  })

  // destroy() does not emit close, so replacing the window on Windows still
  // works. A user close (Alt+F4) hides the palette and leaves the shortcut
  // registered.
  win.on('close', (event) => {
    if (quitting)
      return
    event.preventDefault()
    conceal(win)
  })

  loadRenderer(win, '/search', false)
  return win
}

function present(win: BrowserWindow): void {
  if (win.isDestroyed())
    return
  place(win)
  // show() and the space hand-off both blur the panel for a moment.
  suppressBlurUntil = Date.now() + 450
  raise(win)
  joinActiveSpace(win)
  win.show()
  stayOnActiveSpace(win)
  if (process.platform !== 'darwin')
    app.focus()
  win.focus()
  win.moveTop()
  raise(win)
  if (!win.webContents.isDestroyed())
    win.webContents.send(SEARCH_SHOWN)
}

function place(win: BrowserWindow): void {
  const cursor = screen.getCursorScreenPoint()
  const area = screen.getDisplayNearestPoint(cursor).workArea
  const width = Math.min(SEARCH_WIDTH, Math.max(360, area.width - 32))
  const height = fitHeight(contentHeight, area.height)
  contentHeight = height
  const x = Math.round(area.x + (area.width - width) / 2)
  const preferredY = Math.round(area.y + Math.min(area.height * 0.14, 120))
  const y = Math.max(area.y, Math.min(preferredY, area.y + area.height - height - 8))
  win.setContentBounds({ x, y, width, height }, false)
}

function raise(win: BrowserWindow): void {
  // `floating` sits above normal, snapped, and Stage Manager windows, and
  // under the pinyin candidate window (pop-up menu level on macOS, a later
  // topmost window on Windows). `pop-up-menu` and `screen-saver` paint over
  // that candidate list, so the suggestions never appear above the field.
  win.setAlwaysOnTop(true, 'floating')
  if (process.platform === 'linux')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
}

function joinActiveSpace(win: BrowserWindow): void {
  if (process.platform !== 'darwin')
    return
  // Join every space long enough for AppKit to place the panel on the one
  // the user is in, including the current Stage Manager set and a fullscreen
  // space. The default process-type flip would knock the app down to accessory
  // behind our back and make Stage Manager drop the panel, so skip it and leave
  // the activation policy to `modules/windows/activation.ts`.
  win.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  })
}

function stayOnActiveSpace(win: BrowserWindow): void {
  if (process.platform !== 'darwin')
    return
  // Leaving the panel pinned to every space makes Stage Manager treat it as
  // a stray tile and tuck it away on the next switch. Releasing the flag
  // keeps it on the set where it just appeared.
  win.setVisibleOnAllWorkspaces(false, {
    skipTransformProcessType: true,
  })
  app.focus({ steal: true })
}

function conceal(win: BrowserWindow): void {
  if (win.isDestroyed() || !win.isVisible())
    return
  imeComposing = false
  if (!win.webContents.isDestroyed())
    win.webContents.send(SEARCH_RESET)
  // Collapse to the bare field before hiding. The renderer stops painting once
  // hidden, so the reset it just received cannot report a fresh height; leaving
  // the window tall would make the next open start at the previous result size.
  contentHeight = SEARCH_MIN_HEIGHT
  win.hide()
  const bounds = win.getContentBounds()
  if (bounds.height !== SEARCH_MIN_HEIGHT)
    win.setContentBounds({ ...bounds, height: SEARCH_MIN_HEIGHT }, false)
  // A hidden topmost window can still cover the lock screen on macOS.
  win.setAlwaysOnTop(false)
}

function isReady(win: BrowserWindow): boolean {
  return !win.webContents.isLoadingMainFrame() && win.webContents.getURL() !== ''
}

function fitHeight(height: number, areaHeight: number): number {
  const maxHeight = Math.max(SEARCH_MIN_HEIGHT, areaHeight - 24)
  const rounded = Math.round(height)
  if (!Number.isFinite(rounded))
    return SEARCH_MIN_HEIGHT
  return Math.min(Math.max(SEARCH_MIN_HEIGHT, rounded), Math.min(maxHeight, SEARCH_MAX_HEIGHT))
}
