import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import {
  mergeShortcutMap,
  sameShortcutMap,
  sanitizeShortcutMap,
  SHORTCUT_CATALOG,
  shortcutOverrides,
  type ShortcutId,
  type ShortcutMap,
} from '../../../shared/shortcuts.js'

function shortcutsPath(): string {
  return join(app.getPath('userData'), 'shortcuts.json')
}

function readStored(): unknown {
  try {
    return JSON.parse(readFileSync(shortcutsPath(), 'utf8'))
  }
  catch {
    return null
  }
}

export function writeShortcutMap(map: ShortcutMap): void {
  try {
    writeFileSync(shortcutsPath(), JSON.stringify({ bindings: shortcutOverrides(map) }))
  }
  catch {
    // The in-memory map still applies for this session.
  }
}

export function readClearedShortcuts(): ShortcutId[] {
  const stored = readStored()
  if (typeof stored !== 'object' || stored === null || !('bindings' in stored))
    return []
  const bindings: unknown = stored.bindings
  if (typeof bindings !== 'object' || bindings === null)
    return []
  const record = bindings as Record<string, unknown>
  const cleared: ShortcutId[] = []
  for (const item of SHORTCUT_CATALOG) {
    if (record[item.id] === null)
      cleared.push(item.id)
  }
  return cleared
}

export function readShortcutMap(platform: string): ShortcutMap {
  const merged = mergeShortcutMap(readStored())
  const clean = sanitizeShortcutMap(merged, platform)
  if (!sameShortcutMap(merged, clean))
    writeShortcutMap(clean)
  return clean
}
