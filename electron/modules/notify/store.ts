/**
 * The notifications preference, on disk.
 *
 * Tiny and synchronous like the library's settings store: it is one boolean read
 * once at startup and rewritten when the listener flips the row, which is far too
 * rare to justify a handle or a promise. A file that cannot be written still
 * applies for the session — the module keeps the value in memory — so a read-only
 * profile degrades to "forgot my choice" rather than "silently ignored".
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { notifySettings, type NotifySettings } from '../../../shared/notify.js'

const SETTINGS_FILE = 'notify.json'

function settingsPath(): string {
  return join(app.getPath('userData'), SETTINGS_FILE)
}

function readStored(): unknown {
  try {
    return JSON.parse(readFileSync(settingsPath(), 'utf8'))
  }
  catch {
    return null
  }
}

/** The saved preference, defaulting to "announce every new song". */
export function readNotifySettings(): NotifySettings {
  return notifySettings(readStored())
}

export function writeNotifySettings(settings: NotifySettings): void {
  try {
    writeFileSync(settingsPath(), JSON.stringify({ enabled: settings.enabled }))
  }
  catch {
    // The in-memory setting still applies for this session.
  }
}
