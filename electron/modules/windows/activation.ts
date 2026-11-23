import { app } from 'electron'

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
    console.error('[activation] failed to set the activation policy', error)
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
