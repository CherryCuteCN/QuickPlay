import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { librarySettings, type LibrarySettings } from '../../../shared/library.js'

const SETTINGS_FILE = 'library.json'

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

/**
 * The saved panel settings, defaulting to the right edge and the first platform.
 *
 * The narrowing lives in `librarySettings` so it can be tested without a host
 * process; a settings file written before the platform existed still describes
 * a valid edge, and an unknown platform falls back on its own.
 */
export function readLibrarySettings(): LibrarySettings {
  return librarySettings(readStored())
}

export function writeLibrarySettings(settings: LibrarySettings): void {
  try {
    writeFileSync(settingsPath(), JSON.stringify({
      side: settings.side,
      provider: settings.provider,
      view: settings.view,
    }))
  }
  catch {
    // The in-memory setting still applies for this session.
  }
}
