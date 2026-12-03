import { basename, join } from 'node:path'
import { app, dialog, type IpcMainInvokeEvent } from 'electron'
import { isExtensionSurface, isPluginId, PLUGIN_FILE_EXTENSION, PLUGIN_SONG_ID, type PluginMutationResult } from '@quickplay/plugins'
import { handleDesktopRequest } from '../host/ipc.js'
import { heldWindow } from '../windows/registry.js'
import { installPluginUi } from './frame.js'
import { installPluginExtensions, isOnExtensionSurface } from './extensions.js'
import { pluginStream } from './audio.js'
import { PLUGIN_ENABLE, PLUGIN_EXTENSION_CHANGED, PLUGIN_EXTENSION_LIST, PLUGIN_INSTALL, PLUGIN_LIST, PLUGIN_REMOVE, PLUGIN_SOURCES, PLUGIN_STREAM } from './contract.js'
import { PluginStore } from '@quickplay/plugins/host'

let store: PluginStore | undefined
let picking = false

export function pluginStore(): PluginStore {
  store ??= new PluginStore(join(app.getPath('userData'), 'plugins'))
  return store
}

function settingsWindow(event: IpcMainInvokeEvent) {
  const settings = heldWindow('settings')
  if (!settings || settings.webContents !== event.sender)
    throw new Error('Plugin management is available in settings')
  return settings
}

function publishMutation(result: PluginMutationResult): PluginMutationResult {
  if (result.status === 'ok') {
    for (const shell of ['settings', 'search', 'library'] as const) {
      const owner = heldWindow(shell)?.webContents
      if (owner && !owner.isDestroyed())
        owner.send(PLUGIN_EXTENSION_CHANGED)
    }
  }
  return result
}

export function installPlugins(): void {
  installPluginExtensions(pluginStore)
  installPluginUi(pluginStore)
  handleDesktopRequest(PLUGIN_LIST, (event) => {
    settingsWindow(event)
    return pluginStore().list()
  })

  handleDesktopRequest(PLUGIN_EXTENSION_LIST, (event, surface: unknown) => {
    if (!isExtensionSurface(surface) || !isOnExtensionSurface(event, surface))
      return []
    return pluginStore().list().filter(plugin => plugin.enabled && plugin.extension?.surfaces.includes(surface))
  })

  handleDesktopRequest(PLUGIN_INSTALL, async (event): Promise<PluginMutationResult> => {
    const settings = settingsWindow(event)
    if (picking)
      return { status: 'cancelled' }
    picking = true
    try {
      const result = await dialog.showOpenDialog(settings, {
        properties: ['openFile'],
        filters: [{ name: 'QuickPlay Plugin', extensions: ['json'] }],
      })
      if (result.canceled || !result.filePaths[0] || settings.isDestroyed())
        return { status: 'cancelled' }
      const path = result.filePaths[0]
      if (!basename(path).toLowerCase().endsWith(PLUGIN_FILE_EXTENSION))
        return { status: 'invalid' }
      return publishMutation(pluginStore().install(path))
    }
    finally {
      picking = false
    }
  })

  handleDesktopRequest(PLUGIN_ENABLE, (event, id: unknown, enabled: unknown): PluginMutationResult => {
    settingsWindow(event)
    if (!isPluginId(id) || typeof enabled !== 'boolean')
      return { status: 'invalid' }
    return publishMutation(pluginStore().setEnabled(id, enabled))
  })

  handleDesktopRequest(PLUGIN_REMOVE, (event, id: unknown): PluginMutationResult => {
    settingsWindow(event)
    return isPluginId(id) ? publishMutation(pluginStore().remove(id)) : { status: 'invalid' }
  })

  handleDesktopRequest(PLUGIN_SOURCES, (event) => {
    if (heldWindow('search')?.webContents !== event.sender)
      return []
    return pluginStore().list().filter(plugin => plugin.enabled && plugin.origin).map(({ id, name }) => ({ id, name }))
  })

  handleDesktopRequest(PLUGIN_STREAM, (event, id: unknown, song: unknown) => {
    if (heldWindow('player')?.webContents !== event.sender
      || !isPluginId(id) || typeof song !== 'string' || !PLUGIN_SONG_ID.test(song))
      return null
    const active = pluginStore().activeMusic(id)
    return active ? pluginStream(active, song) : null
  })
}
