import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { updateMirrorUrl } from '@quickplay/updater'
import { logger } from '../log/index.js'

export function configuredMirror(): URL | null {
  try {
    const manifest = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8'))
    return updateMirrorUrl(manifest.quickplayUpdateMirror)
  }
  catch (error) {
    logger('updater').warn('Could not read the update mirror configuration', { error })
    return null
  }
}

function preferencePath(): string {
  return join(app.getPath('userData'), 'update-mirror')
}

export function readMirrorPreference(): boolean {
  try {
    return readFileSync(preferencePath(), 'utf8') === 'enabled'
  }
  catch {
    return false
  }
}

export function saveMirrorPreference(enabled: boolean): void {
  const path = preferencePath()
  const pending = `${path}.tmp`
  try {
    writeFileSync(pending, enabled ? 'enabled' : 'disabled')
    renameSync(pending, path)
  }
  catch (error) {
    logger('updater').warn('Could not save the update mirror preference', { error })
  }
}
