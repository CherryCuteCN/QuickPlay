/**
 * The lyric IPC surface, provider-neutral.
 *
 * The overlay requests a sheet with the provider and song id the clock is
 * playing, and the main process dispatches to whichever platform registered a
 * resolver. Keeping this outside any provider's own IPC module is what stops the
 * overlay from needing to know that QQ Music exists.
 */

import { isPluginId } from '@quickplay/plugins'
import { pluginLyrics } from '@quickplay/plugins/host'
import { handleDesktopRequest } from '../../host/ipc.js'
import { pluginStore } from '../../plugins/main.js'
import { LYRIC_SHEET } from './contract.js'
import { resolveLyricSheet } from './registry.js'

let installed = false

/** Guards the id before it reaches a provider: both fields arrive from a renderer. */
const SONG_ID = /^[0-9A-Za-z]{1,128}$/
const PROVIDER_ID = /^[a-z]{1,32}$/

export function installLyricIpc(): void {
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
