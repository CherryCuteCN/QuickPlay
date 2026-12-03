export const extensionSurfaces = [
  'settings.plugins', 'settings.appearance', 'settings.quality', 'settings.lyrics', 'settings.library',
  'settings.notify', 'settings.shortcuts', 'settings.language', 'settings.providers', 'settings.about',
  'search', 'library',
] as const
export type ExtensionSurface = (typeof extensionSurfaces)[number]

export const extensionPermissions = [
  'appearance.theme', 'appearance.read', 'playback.control', 'playback.read', 'window.open', 'storage',
] as const
export type ExtensionPermission = (typeof extensionPermissions)[number]

export function isExtensionSurface(value: unknown): value is ExtensionSurface {
  return extensionSurfaces.some(surface => surface === value)
}

export function extensionSurfacePath(surface: ExtensionSurface): string {
  return '/' + surface.replace('.', '/')
}

export function isExtensionPermission(value: unknown): value is ExtensionPermission {
  return extensionPermissions.some(permission => permission === value)
}

export type ExtensionState = Record<string, string | number | boolean | null>

export interface ExtensionInput {
  surface: ExtensionSurface
  action: string | null
  state: ExtensionState
}

export type ExtensionBlock =
  | { type: 'text', text: string }
  | { type: 'button', label: string, action: string }

export type PluginTheme = 'system' | 'light' | 'dark'
export type PluginPlaybackMode = 'order' | 'all' | 'one' | 'shuffle'

export type ExtensionEffect =
  | { type: 'appearance.theme', value: PluginTheme }
  | { type: 'playback.control', value: 'play' | 'pause' | 'toggle' | 'next' | 'previous' | 'stop' | 'cycleMode' }
  | { type: 'playback.seek' | 'playback.volume', value: number }
  | { type: 'playback.mode', value: PluginPlaybackMode }

export interface PluginPlaybackSnapshot {
  status: 'playing' | 'paused' | 'stopped'
  positionMs: number
  volume: number
  muted: boolean
  mode: PluginPlaybackMode
  canNext: boolean
  canPrevious: boolean
  track: { title: string, artist: string, album: string, durationMs: number } | null
}

export type PluginUiRequest =
  | { type: 'app.info' | 'appearance.read' | 'playback.read' | 'window.open' | 'window.close' }
  | { type: 'window.resize', width: number, height: number }
  | { type: 'storage.get' | 'storage.remove', key: string }
  | { type: 'storage.set', key: string, value: string }

export interface PluginUiResults {
  'app.info': { version: string, platform: string }
  'appearance.read': { preference: PluginTheme, dark: boolean }
  'playback.read': PluginPlaybackSnapshot
  'window.open': boolean
  'window.close': boolean
  'window.resize': boolean
  'storage.get': string
  'storage.remove': boolean
  'storage.set': boolean
}

export interface ExtensionView {
  blocks: ExtensionBlock[]
}

export interface ExtensionOutput extends ExtensionView {
  state?: ExtensionState
  effect?: ExtensionEffect
}

/** Implement this signature as the named `update` export of a plugin's TypeScript entry. */
export type ExtensionUpdate = (input: ExtensionInput) => ExtensionOutput

export interface PluginUiHost {
  readonly surface: ExtensionSurface | 'window'
  readonly permissions: readonly ExtensionPermission[]
  readonly ready: Promise<void>
  invoke: (effect: ExtensionEffect) => Promise<boolean>
  request: <Type extends PluginUiRequest['type']>(
    request: { type: Type } & PluginUiRequest,
  ) => Promise<PluginUiResults[Type] | null>
  resize: (height: number) => void
}

export function pluginUiHost(): PluginUiHost {
  return (globalThis as typeof globalThis & { quickplayPlugin: PluginUiHost }).quickplayPlugin
}

export interface ExtensionGrant {
  surfaces: ExtensionSurface[]
  permissions: ExtensionPermission[]
}

export interface FrameExtensionGrant extends ExtensionGrant {
  network?: boolean
}
