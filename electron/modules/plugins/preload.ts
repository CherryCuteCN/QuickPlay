import { ipcRenderer } from 'electron'
import type { PluginProviderSource, PluginSettingsBridge, PluginStream, PluginSurfaceBridge, PluginUiStatus } from '@quickplay/plugins'
import { PLUGIN_ENABLE, PLUGIN_EXTENSION_ACTION, PLUGIN_EXTENSION_CHANGED, PLUGIN_EXTENSION_LIST, PLUGIN_EXTENSION_OPEN, PLUGIN_INSTALL, PLUGIN_LIST, PLUGIN_REMOVE, PLUGIN_SOURCES, PLUGIN_STREAM, PLUGIN_UI_BOUNDS, PLUGIN_UI_CLOSE, PLUGIN_UI_OPEN, PLUGIN_UI_STATUS, PLUGIN_WINDOW_OPEN } from './contract.js'

export function installPluginSettingsPreload(): PluginSettingsBridge {
  return {
    list: () => ipcRenderer.invoke(PLUGIN_LIST),
    install: () => ipcRenderer.invoke(PLUGIN_INSTALL),
    setEnabled: (id, enabled) => ipcRenderer.invoke(PLUGIN_ENABLE, id, enabled),
    remove: id => ipcRenderer.invoke(PLUGIN_REMOVE, id),
  }
}

export function installPluginSurfacePreload(): PluginSurfaceBridge {
  return {
    listExtensions: surface => ipcRenderer.invoke(PLUGIN_EXTENSION_LIST, surface),
    onExtensionsChanged(listener) {
      const receive = () => listener()
      ipcRenderer.on(PLUGIN_EXTENSION_CHANGED, receive)
      return () => { ipcRenderer.removeListener(PLUGIN_EXTENSION_CHANGED, receive) }
    },
    openPluginWindow: (id, surface) => ipcRenderer.invoke(PLUGIN_WINDOW_OPEN, id, surface),
    openExtension: (id, surface) => ipcRenderer.invoke(PLUGIN_EXTENSION_OPEN, id, surface),
    runExtensionAction: (id, surface, action) => ipcRenderer.invoke(PLUGIN_EXTENSION_ACTION, id, surface, action),
    openPluginUi: (id, surface) => ipcRenderer.invoke(PLUGIN_UI_OPEN, id, surface),
    placePluginUi: (token, bounds) => ipcRenderer.send(PLUGIN_UI_BOUNDS, token, bounds),
    onPluginUiStatus(listener) {
      const receive = (_event: unknown, status: PluginUiStatus) => listener(status)
      ipcRenderer.on(PLUGIN_UI_STATUS, receive)
      return () => { ipcRenderer.removeListener(PLUGIN_UI_STATUS, receive) }
    },
    closePluginUi: (token) => { void ipcRenderer.invoke(PLUGIN_UI_CLOSE, token).catch(() => {}) },
  }
}

export function pluginSources(): Promise<PluginProviderSource[]> {
  return ipcRenderer.invoke(PLUGIN_SOURCES)
}

export function resolvePluginStream(provider: string, songId: string): Promise<PluginStream | null> {
  return ipcRenderer.invoke(PLUGIN_STREAM, provider, songId)
}
