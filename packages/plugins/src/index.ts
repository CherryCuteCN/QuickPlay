import type { AudioQuality } from '@quickplay/providers/quality'
import type { ExtensionSurface, ExtensionView, FrameExtensionGrant } from './extensions.js'

export * from './extensions.js'
export { parsePluginUiMessage, parsePluginUiRequest } from './frame-messages.js'

export const MUSIC_PLUGIN_API_VERSION = 1
export const EXTENSION_PLUGIN_API_VERSION = 2
export const FRAME_PLUGIN_API_VERSION = 3
export const PLUGIN_FILE_EXTENSION = '.quickplay-plugin.json'
export const PLUGIN_ID = /^plugin-[a-z0-9]+(?:-[a-z0-9]+)*$/
export const PLUGIN_SONG_ID = /^[0-9A-Za-z]{1,128}$/
export type PluginId = `plugin-${string}`

export function isPluginId(value: unknown): value is PluginId {
  return typeof value === 'string' && value.length <= 32 && PLUGIN_ID.test(value)
}

export interface PluginProviderSource {
  id: PluginId
  name: string
}

export interface InstalledPlugin extends PluginProviderSource {
  version: string
  origin?: string
  lyrics: boolean
  extension?: FrameExtensionGrant & { runtime?: 'frame' }
  enabled: boolean
}

export type PluginMutationResult =
  | { status: 'ok', plugins: InstalledPlugin[] }
  | { status: 'cancelled' | 'invalid' | 'duplicate' | 'limit' | 'storage' }

export interface PluginStream {
  url: string
  target: AudioQuality
  delivered: AudioQuality
  available: AudioQuality[]
}

export interface PluginUiBounds {
  x: number
  y: number
  width: number
  height: number
}

export type PluginUiStatus =
  | { token: string, kind: 'resize', height: number }
  | { token: string, kind: 'closed', failed: boolean }

export interface PluginSettingsBridge {
  list: () => Promise<InstalledPlugin[]>
  install: () => Promise<PluginMutationResult>
  setEnabled: (id: PluginId, enabled: boolean) => Promise<PluginMutationResult>
  remove: (id: PluginId) => Promise<PluginMutationResult>
}

export interface PluginSurfaceBridge {
  listExtensions: (surface: ExtensionSurface) => Promise<InstalledPlugin[]>
  onExtensionsChanged: (listener: () => void) => () => void
  openPluginWindow: (id: PluginId, surface: ExtensionSurface) => Promise<boolean>
  openExtension: (id: PluginId, surface: ExtensionSurface) => Promise<ExtensionView | null>
  runExtensionAction: (id: PluginId, surface: ExtensionSurface, action: string) => Promise<ExtensionView | null>
  openPluginUi: (id: PluginId, surface: ExtensionSurface) => Promise<string | null>
  placePluginUi: (token: string, bounds: PluginUiBounds | null) => void
  onPluginUiStatus: (listener: (status: PluginUiStatus) => void) => () => void
  closePluginUi: (token: string) => void
}
