export const extensionSurfaces = ['settings.plugins', 'settings.appearance'] as const
export type ExtensionSurface = (typeof extensionSurfaces)[number]

export const extensionPermissions = ['appearance.theme', 'playback.control'] as const
export type ExtensionPermission = (typeof extensionPermissions)[number]

export function isExtensionSurface(value: unknown): value is ExtensionSurface {
  return extensionSurfaces.some(surface => surface === value)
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

export type ExtensionEffect =
  | { type: 'appearance.theme', value: 'system' | 'light' | 'dark' }
  | { type: 'playback.control', value: 'play' | 'pause' | 'toggle' | 'next' | 'previous' }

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
  readonly surface: ExtensionSurface
  readonly permissions: readonly ExtensionPermission[]
  readonly ready: Promise<void>
  invoke: (effect: ExtensionEffect) => Promise<boolean>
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
