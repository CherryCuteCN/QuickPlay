import { handleDesktopRequest } from '../host/ipc.js'
import { BrowserWindow, globalShortcut } from 'electron'
import {
  canonicalAccelerator,
  conflictingShortcut,
  defaultCandidates,
  defaultShortcutMap,
  isCatalogDefault,
  isReservedAccelerator,
  isShortcutId,
  SHORTCUT_CATALOG,
  shortcutDefinition,
  type ShortcutId,
  type ShortcutMap,
  type ShortcutState,
  type ShortcutWriteResult,
} from '../../../shared/shortcuts.js'
import { SHORTCUTS_LIST, SHORTCUTS_RESET, SHORTCUTS_SET, SHORTCUTS_SUSPEND } from './contract.js'
import { readClearedShortcuts, readShortcutMap, writeShortcutMap } from './store.js'
import { toggleSearchWindow } from '../windows/search.js'
import { toggleLyricsWindow } from '../windows/lyrics.js'
import { toggleLibraryWindow } from '../library/main.js'
import { togglePlayerWindow } from '../windows/player.js'
import { openSettingsWindow } from '../windows/settings.js'
import { sendMediaCommand } from '../media/main.js'

type PublishOpenSettings = (accelerator: string | null) => void

let installed = false
let map: ShortcutMap = defaultShortcutMap()
let restingDefaults: Record<ShortcutId, string> = Object.fromEntries(
  SHORTCUT_CATALOG.map(item => [item.id, item.accelerator]),
) as Record<ShortcutId, string>
let suspended = false
let holding: BrowserWindow | null = null
let published: string | null | undefined
let publishOpenSettings: PublishOpenSettings | null = null
const available = new Set<ShortcutId>()
const active = new Set<string>()
const failures = new Map<ShortcutId, 'invalid' | 'taken'>()

function snapshot(): ShortcutState {
  return {
    bindings: SHORTCUT_CATALOG.map(item => ({
      id: item.id,
      accelerator: map[item.id],
      registered: map[item.id] !== null && available.has(item.id),
      defaultAccelerator: restingDefaults[item.id],
    })),
  }
}

function acceleratorIsFree(accelerator: string, id: ShortcutId): boolean {
  if (isReservedAccelerator(accelerator, process.platform))
    return false
  if (conflictingShortcut(map, id, accelerator, process.platform))
    return false
  // Already registered by this app, so the probe must not treat it as taken.
  if (active.has(accelerator))
    return true
  try {
    const ok = globalShortcut.register(accelerator, () => {})
    if (ok)
      globalShortcut.unregister(accelerator)
    return ok
  }
  catch {
    return false
  }
}

function chooseDefault(id: ShortcutId): string {
  for (const candidate of defaultCandidates(id)) {
    if (acceleratorIsFree(candidate, id))
      return candidate
  }
  return shortcutDefinition(id).accelerator
}

function adoptDefaults(cleared: readonly ShortcutId[]): void {
  for (const item of SHORTCUT_CATALOG) {
    const chosen = chooseDefault(item.id)
    restingDefaults[item.id] = chosen
    const current = map[item.id]
    if (cleared.includes(item.id))
      continue
    if (current && !isCatalogDefault(item.id, current))
      continue
    map[item.id] = chosen
  }
}

function dispatch(id: ShortcutId): void {
  if (!publishOpenSettings)
    return
  if (id === 'openSettings')
    openSettingsWindow()
  if (id === 'openSearch')
    toggleSearchWindow()
  if (id === 'openPlayer')
    togglePlayerWindow()
  if (id === 'openLyrics')
    toggleLyricsWindow()
  if (id === 'openLibrary')
    toggleLibraryWindow()
  // The one transport action in this catalog: it is routed to whichever
  // renderer owns the audio element, exactly as the tray's play/skip rows are.
  if (id === 'cycleMode')
    sendMediaCommand({ command: 'cycleMode' })
}

const hintListeners = new Set<() => void>()

/**
 * Runs an action by id, for the tray menu's rows.
 *
 * The rows display the same accelerators that `globalShortcut` owns, but the
 * accelerator there is a label, not a second binding: on Linux and Windows
 * `registerAccelerator: false` keeps the menu from claiming it, and macOS only
 * applies a tray menu's key equivalent inside the open menu — where the system
 * routes the keystroke to the menu rather than to a global hotkey. A click on
 * the row is therefore the only thing that arrives here.
 */
export function runShortcut(id: ShortcutId): void {
  dispatch(id)
}

/**
 * The accelerator a menu row should display for a binding, or null.
 *
 * Null means "advertise nothing": either the binding was cleared, or the system
 * refused to register it — a glyph beside a row promises a keystroke, and a
 * refused one silently does nothing.
 *
 * Suspension is deliberately not consulted. It lasts only while the settings
 * page is capturing a chord, and hints that vanished and reappeared on every
 * recorded key would make the tray flicker for nothing.
 */
export function shortcutHint(id: ShortcutId): string | null {
  const accelerator = map[id]
  if (!accelerator || failures.has(id))
    return null
  return accelerator
}

/** Calls `listener` whenever a binding or its registration state changes. */
export function onShortcutsChanged(listener: () => void): () => void {
  hintListeners.add(listener)
  return () => {
    hintListeners.delete(listener)
  }
}

function syncMenu(): void {
  if (!publishOpenSettings)
    return
  // Leave the menu accelerator in place while a capture is suspended. Rebuilding
  // the menu can blur the settings window and cancel the keystroke we just asked for.
  const accelerator = map.openSettings
  if (published === accelerator)
    return
  published = accelerator
  publishOpenSettings(accelerator)
}

function checkBinding(id: ShortcutId, accelerator: string): void {
  const enabled = publishOpenSettings !== null
  try {
    const ok = globalShortcut.register(accelerator, () => {
      if (enabled)
        dispatch(id)
    })
    if (!ok) {
      failures.set(id, 'taken')
      return
    }
    if (enabled)
      active.add(accelerator)
    else
      globalShortcut.unregister(accelerator)
    available.add(id)
  }
  catch {
    // Electron throws when the accelerator string is not one it accepts.
    failures.set(id, 'invalid')
  }
}

function apply(): void {
  for (const accelerator of active)
    globalShortcut.unregister(accelerator)
  active.clear()
  available.clear()
  failures.clear()
  if (!suspended) {
    for (const item of SHORTCUT_CATALOG) {
      const accelerator = map[item.id]
      if (!accelerator)
        continue
      checkBinding(item.id, accelerator)
    }
  }
  syncMenu()
  for (const listener of hintListeners) listener()
}

function detachHold(): void {
  if (!holding)
    return
  holding.removeListener('closed', releaseFromWindow)
  if (!holding.webContents.isDestroyed())
    holding.webContents.removeListener('destroyed', releaseFromWindow)
  holding = null
}

function releaseFromWindow(): void {
  detachHold()
  if (!suspended)
    return
  suspended = false
  apply()
}

function hold(win: BrowserWindow | null): void {
  suspended = true
  apply()
  if (!win || holding === win)
    return
  detachHold()
  holding = win
  win.on('closed', releaseFromWindow)
  win.webContents.on('destroyed', releaseFromWindow)
}

function release(): void {
  detachHold()
  if (!suspended)
    return
  suspended = false
  apply()
}

function assign(id: ShortcutId, raw: string | null): ShortcutWriteResult {
  if (raw === null) {
    map[id] = null
    suspended = false
    detachHold()
    writeShortcutMap(map)
    apply()
    return { ok: true, state: snapshot() }
  }
  const accelerator = canonicalAccelerator(raw)
  if (!accelerator)
    return { ok: false, reason: 'invalid' }
  if (isReservedAccelerator(accelerator, process.platform))
    return { ok: false, reason: 'reserved' }
  const other = conflictingShortcut(map, id, accelerator, process.platform)
  if (other)
    return { ok: false, reason: 'conflict', otherId: other }

  const previous = map[id]
  map[id] = accelerator
  suspended = false
  detachHold()
  writeShortcutMap(map)
  apply()
  if (!available.has(id)) {
    const reason = failures.get(id) ?? 'taken'
    map[id] = previous
    writeShortcutMap(map)
    apply()
    return { ok: false, reason }
  }
  return { ok: true, state: snapshot() }
}

function reset(only?: ShortcutId): ShortcutState {
  suspended = false
  detachHold()
  const ids = only ? [only] : SHORTCUT_CATALOG.map(item => item.id)
  for (const id of ids)
    map[id] = null
  for (const id of ids) {
    const chosen = chooseDefault(id)
    restingDefaults[id] = chosen
    map[id] = chosen
  }
  apply()
  writeShortcutMap(map)
  return snapshot()
}

export function installShortcuts(): void {
  if (installed)
    return
  installed = true
  map = readShortcutMap(process.platform)
  adoptDefaults(readClearedShortcuts())

  handleDesktopRequest(SHORTCUTS_LIST, () => snapshot())
  handleDesktopRequest(SHORTCUTS_SET, (_event, id: unknown, accelerator: unknown) => {
    if (!isShortcutId(id) || (accelerator !== null && typeof accelerator !== 'string'))
      return { ok: false, reason: 'invalid' } satisfies ShortcutWriteResult
    return assign(id, accelerator)
  })
  handleDesktopRequest(SHORTCUTS_RESET, (_event, id: unknown) => {
    if (id !== undefined && !isShortcutId(id))
      return snapshot()
    return reset(isShortcutId(id) ? id : undefined)
  })
  handleDesktopRequest(SHORTCUTS_SUSPEND, (event, paused: unknown) => {
    if (paused !== true && paused !== false)
      return
    if (paused)
      hold(BrowserWindow.fromWebContents(event.sender))
    else
      release()
  })

  apply()
  writeShortcutMap(map)
}

export function enableShortcuts(publish: PublishOpenSettings): void {
  publishOpenSettings = publish
  apply()
}
