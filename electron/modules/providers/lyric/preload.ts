import { ipcRenderer } from 'electron'
import type { LyricSheet } from '@quickplay/providers'
import { LYRIC_SHEET } from './contract.js'

/**
 * The lyric lookup, available from any renderer.
 *
 * Deliberately one function and not one per provider: the caller passes the
 * provider id it is already playing, so the overlay never learns which platforms
 * exist.
 */
export function installLyricPreload(): {
  /** Null when nothing could answer; a sheet with no lines when the track has no words. */
  sheet: (provider: string, songId: string) => Promise<LyricSheet | null>
} {
  return {
    sheet(provider: string, songId: string): Promise<LyricSheet | null> {
      return ipcRenderer.invoke(LYRIC_SHEET, provider, songId)
    },
  }
}
