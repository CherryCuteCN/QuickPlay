import { isPluginId } from '@quickplay/plugins'
import { pluginLyrics } from '@quickplay/plugins/host'
import { handleDesktopRequest } from '../../host/ipc.js'
import { pluginStore } from '../../plugins/main.js'
import { LYRIC_SHEET } from './contract.js'
import type { LyricSheet } from '@quickplay/providers'

let installed = false

/** Guards the id before it reaches a provider: both fields arrive from a renderer. */
const SONG_ID = /^[0-9A-Za-z]{1,128}$/
const PROVIDER_ID = /^[a-z]{1,32}$/

export function installLyricIpc(resolveLyricSheet: (provider: string, songId: string) => Promise<LyricSheet | null>): void {
  if (installed)
    return
  installed = true

  handleDesktopRequest(LYRIC_SHEET, async (_event, rawProvider: unknown, rawSongId: unknown) => {
    if (typeof rawSongId !== 'string' || !SONG_ID.test(rawSongId))
      return null
    if (isPluginId(rawProvider)) {
      const active = pluginStore().activeMusic(rawProvider)
      return active ? pluginLyrics(active, rawSongId) : null
    }
    if (typeof rawProvider !== 'string' || !PROVIDER_ID.test(rawProvider))
      return null
    return resolveLyricSheet(rawProvider, rawSongId)
  })
}
