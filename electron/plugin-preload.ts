import { contextBridge, ipcRenderer } from 'electron'
import { isExtensionPermission, isExtensionSurface, parsePluginUiMessage, parsePluginUiRequest, type PluginUiHost } from '@quickplay/plugins'
import { PLUGIN_UI_CONTEXT_ARGUMENT, PLUGIN_UI_INVOKE, PLUGIN_UI_PULSE, PLUGIN_UI_REQUEST, PLUGIN_UI_RESIZE } from './modules/plugins/contract.js'

const browserNavigator = navigator as Navigator & { userActivation?: { isActive: boolean } }
const argument = process.argv.find(value => value.startsWith(PLUGIN_UI_CONTEXT_ARGUMENT))
const options = argument ? JSON.parse(argument.slice(PLUGIN_UI_CONTEXT_ARGUMENT.length)) as {
  surface?: unknown, permissions?: unknown
} : null

if (process.isMainFrame && options && (isExtensionSurface(options.surface) || options.surface === 'window') && Array.isArray(options.permissions)) {
  let calls = 0
  const host: PluginUiHost = {
    surface: options.surface,
    permissions: options.permissions.filter(isExtensionPermission),
    ready: Promise.resolve(),
    async invoke(effect) {
      const message = parsePluginUiMessage({ type: 'invoke', id: 1, effect })
      if (message?.type !== 'invoke' || calls >= 4)
        return false
      calls += 1
      try {
        return await ipcRenderer.invoke(PLUGIN_UI_INVOKE, message.effect) === true
      }
      catch {
        return false
      }
      finally {
        calls -= 1
      }
    },
    async request(raw) {
      const request = parsePluginUiRequest(raw)
      if (!request || calls >= 4)
        return null
      calls += 1
      try {
        const activated = request.type === 'window.open' && browserNavigator.userActivation?.isActive === true
        return await ipcRenderer.invoke(PLUGIN_UI_REQUEST, request, activated)
      }
      catch {
        return null
      }
      finally {
        calls -= 1
      }
    },
    resize(height) {
      const message = parsePluginUiMessage({ type: 'resize', height })
      if (message?.type === 'resize')
        ipcRenderer.send(PLUGIN_UI_RESIZE, message.height)
    },
  }
  contextBridge.exposeInMainWorld('quickplayPlugin', host)
  const pulse = () => ipcRenderer.send(PLUGIN_UI_PULSE)
  pulse()
  setInterval(pulse, 1000)
}
