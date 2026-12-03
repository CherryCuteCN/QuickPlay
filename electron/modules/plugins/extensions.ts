import { EXTENSION_PLUGIN_API_VERSION, extensionSurfacePath, isExtensionSurface, isPluginId, type ExtensionEffect, type ExtensionState, type ExtensionSurface, type ExtensionView } from '@quickplay/plugins'
import { runExtension, type PluginStore } from '@quickplay/plugins/host'
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { applyThemePreference } from '../chrome/main.js'
import { handleDesktopRequest } from '../host/ipc.js'
import { pluginWorkerPath } from '../host/paths.js'
import { isRendererUrl } from '../host/url.js'
import { sendMediaCommand } from '../media/main.js'
import { heldWindow } from '../windows/registry.js'
import { PLUGIN_EXTENSION_ACTION, PLUGIN_EXTENSION_OPEN } from './contract.js'

interface ExtensionSession {
  actions: Set<string>
  state: ExtensionState
  busy: boolean
}

const sessions = new WeakMap<AbortSignal, Map<ExtensionSurface, ExtensionSession>>()
export function isOnExtensionSurface(event: IpcMainEvent | IpcMainInvokeEvent, surface: ExtensionSurface): boolean {
  const owner = heldWindow(surface === 'search' || surface === 'library' ? surface : 'settings')
  const frame = event.senderFrame
  return Boolean(owner && owner.webContents === event.sender && frame && !frame.detached
    && frame === event.sender.mainFrame && isExtensionSurfaceUrl(frame.url, surface))
}

export function isExtensionSurfaceUrl(value: string, surface: ExtensionSurface): boolean {
  return isRendererUrl(value) && URL.parse(value)?.pathname.replace(/\/$/, '') === extensionSurfacePath(surface)
}

export function applyExtensionEffect(effect: ExtensionEffect): boolean {
  switch (effect.type) {
    case 'appearance.theme':
      applyThemePreference(effect.value)
      return true
    case 'playback.control': return sendMediaCommand({ command: effect.value })
    case 'playback.seek': return sendMediaCommand({ command: 'seek', positionMs: effect.value })
    case 'playback.volume': return sendMediaCommand({ command: 'volume', volume: effect.value })
    case 'playback.mode': return sendMediaCommand({ command: 'setMode', mode: effect.value })
  }
}

function sessionFor(signal: AbortSignal, surface: ExtensionSurface): ExtensionSession {
  let surfaces = sessions.get(signal)
  if (!surfaces) {
    surfaces = new Map()
    sessions.set(signal, surfaces)
  }
  let session = surfaces.get(surface)
  if (!session) {
    session = { actions: new Set(), state: {}, busy: false }
    surfaces.set(surface, session)
  }
  return session
}

export function installPluginExtensions(store: () => PluginStore): void {
  async function update(event: IpcMainInvokeEvent, id: unknown, surface: unknown, action: string | null): Promise<ExtensionView | null> {
    if (!isPluginId(id) || !isExtensionSurface(surface) || !isOnExtensionSurface(event, surface))
      return null
    const active = store().active(id)
    if (active?.manifest.apiVersion !== EXTENSION_PLUGIN_API_VERSION)
      return null

    const session = sessionFor(active.signal, surface)
    if (session.busy || (action !== null && !session.actions.has(action)))
      return null
    session.busy = true
    try {
      const output = await runExtension(pluginWorkerPath(), { ...active, manifest: active.manifest }, {
        surface, action, state: session.state,
      })
      if (!output || active.signal.aborted || !isOnExtensionSurface(event, surface))
        return null
      if (output.effect && !applyExtensionEffect(output.effect))
        return null
      if (output.state)
        session.state = output.state
      session.actions.clear()
      for (const block of output.blocks) {
        if (block.type === 'button')
          session.actions.add(block.action)
      }
      return { blocks: output.blocks }
    }
    finally {
      session.busy = false
    }
  }

  handleDesktopRequest(PLUGIN_EXTENSION_OPEN, (event, id: unknown, surface: unknown) => update(event, id, surface, null))
  handleDesktopRequest(PLUGIN_EXTENSION_ACTION, (event, id: unknown, surface: unknown, action: unknown) =>
    typeof action === 'string' && action.length <= 48 ? update(event, id, surface, action) : null)
}
