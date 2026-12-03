import { app, nativeTheme } from 'electron'
import { dockFallbackIcon } from '../branding/index.js'
import { logger } from '../log/index.js'

const log = logger('activation')
// Leave the bundle icon in control on macOS 26+ so the system can apply
// Dark, Clear and Tinted even when the app's own theme differs.
const usesFallbackDockIcon = process.platform === 'darwin'
  && (!app.isPackaged || Number.parseInt(process.getSystemVersion(), 10) < 26)

// macOS reads a process's activation policy from Info.plist before main() runs,
// so the packaged app declares `LSUIElement` and boots as an accessory process:
// menu bar item only, no Dock icon to flash on cold start.
//
// Two things still need the `regular` policy back:
//
// - a real window (settings) needs the app menu for Cmd+W / Cmd+Q / Edit, and
// - a failed tray icon would otherwise leave the app with no way in at all.
//
// Everything funnels through `sync()` so those two never fight each other.
let trayAvailable = false
let regularWindowOpen = false

/**
 * Re-applies our icon to the Dock.
 *
 * `dock.setIcon` is lost every time the activation policy changes: raising the
 * app to `regular` makes macOS rebuild the Dock tile from the bundle, which in
 * development is Electron.app. So this has to run *after* every policy write,
 * not once at startup — otherwise `pnpm electron:dev` shows Electron's logo the
 * moment the settings window opens.
 */
function applyDockIcon(): void {
  if (!app.isReady() || (!regularWindowOpen && trayAvailable))
    return
  try {
    app.dock?.setIcon(dockFallbackIcon())
  }
  catch (error) {
    // A Dock icon is cosmetic; never take the app down over it.
    log.error('Could not set the Dock icon', { error })
  }
}

if (usesFallbackDockIcon)
  nativeTheme.on('updated', applyDockIcon)

function sync(): void {
  if (process.platform !== 'darwin')
    return
  const policy = regularWindowOpen || !trayAvailable ? 'regular' : 'accessory'
  try {
    // Intentionally not memoized: setting the policy is a cheap native call,
    // and skipping one because an earlier attempt ran too early (before
    // `ready`) would leave a Dock icon that was supposed to be gone.
    app.setActivationPolicy(policy)
  }
  catch (error) {
    // Never let a Dock/activation failure take the app down with it.
    log.error('Could not set the activation policy', { error })
  }
  // Only meaningful while the policy is `regular`; with `accessory` there is no
  // tile to paint, and the call is a harmless no-op.
  if (usesFallbackDockIcon && policy === 'regular') {
    applyDockIcon()
    // Raising the policy makes macOS rebuild the Dock tile from the bundle, and
    // that rebuild can land a run loop later — which would silently undo the
    // call above. Re-applying once on the next tick is cheap and covers it.
    setImmediate(applyDockIcon)
  }
}

// Development runs inside Electron.app, which owns a Dock icon that no
// Info.plist of ours can suppress. Calling this before `ready` is the only way
// to keep the dev launch from painting one; `installTray` re-applies the same
// state once the app is ready, which covers the call being too early.
export function startWithoutDockIcon(): void {
  trayAvailable = true
  regularWindowOpen = false
  sync()
}

export function setTrayAvailable(available: boolean): void {
  trayAvailable = available
  sync()
}

export function setRegularWindowOpen(open: boolean): void {
  regularWindowOpen = open
  sync()
}
