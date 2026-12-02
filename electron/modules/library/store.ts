import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { isLibrarySide, type LibrarySettings, type LibrarySide } from '../../../shared/library.js'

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

/** The saved panel settings, defaulting to the right edge. */
export function readLibrarySettings(): LibrarySettings {
  const stored = readStored()
  if (stored && typeof stored === 'object' && 'side' in stored) {
    const side = (stored as { side: unknown }).side
    if (isLibrarySide(side))
      return { side }
  }
  return { side: defaultSide() }
}

export function writeLibrarySettings(settings: LibrarySettings): void {
  try {
    writeFileSync(settingsPath(), JSON.stringify({ side: settings.side }))
  }
  catch {
    // The in-memory setting still applies for this session.
  }
}

/**
 * Where a fresh install parks the panel.
 *
 * The right edge by default, because the capsule already lives at the bottom
 * centre and a listener reading a list usually has their app content on the
 * left. It is only a default: the setting is one click away in both places.
 */
function defaultSide(): LibrarySide {
  return 'right'
}
