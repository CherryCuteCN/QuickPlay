import { audioQualities, type AudioQuality } from '@quickplay/providers/quality'
import { EXTENSION_PLUGIN_API_VERSION, FRAME_PLUGIN_API_VERSION, MUSIC_PLUGIN_API_VERSION, isPluginId, type PluginId } from './index.js'
import { extensionPermissions, extensionSurfaces, isExtensionPermission, isExtensionSurface, type ExtensionGrant, type FrameExtensionGrant } from './extensions.js'

export const MANIFEST_LIMIT = 16 * 1024
export const PACKAGE_LIMIT = 256 * 1024
export const FRAME_PACKAGE_LIMIT = 4 * 1024 * 1024
const ENTRY_LIMIT = 224 * 1024
export const PLUGIN_LIMIT = 32

interface PluginIdentity {
  id: PluginId
  name: string
  version: string
}

export interface MusicPluginManifest extends PluginIdentity {
  apiVersion: typeof MUSIC_PLUGIN_API_VERSION
  capabilities: {
    musicProvider: {
      origin: string
      search: string
      audio: string
      quality: AudioQuality
      lyrics?: string
    }
  }
}

export interface ExtensionPluginManifest extends PluginIdentity {
  apiVersion: typeof EXTENSION_PLUGIN_API_VERSION
  entry: string
  capabilities: { extension: ExtensionGrant }
}

export interface FramePluginManifest extends PluginIdentity {
  apiVersion: typeof FRAME_PLUGIN_API_VERSION
  entry: string
  styles?: string
  capabilities: { extension: FrameExtensionGrant }
}

export type PluginManifest = MusicPluginManifest | ExtensionPluginManifest | FramePluginManifest

export function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

export function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every(key => keys.includes(key))
}

export function cleanText(value: unknown, limit: number): string | null {
  if (typeof value !== 'string' || value.length > limit || /[\p{Cc}\p{Cf}]/u.test(value))
    return null
  return value.trim() || null
}

export function publicOrigin(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 253)
    return null
  const url = URL.parse(value)
  if (url?.protocol !== 'https:' || url.port || url.origin !== value || url.href !== `${value}/`)
    return null
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(url.hostname))
    return null
  if (/(?:^|\.)(?:localhost|local|internal|test|example|invalid|onion|arpa)$/.test(url.hostname))
    return null
  return url.origin
}

function endpoint(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && /^(?:\/[A-Za-z0-9_-]+)+$/.test(value)
}

function audioQuality(value: unknown): value is AudioQuality {
  return (audioQualities as readonly unknown[]).includes(value)
}

export function parseManifest(value: unknown): PluginManifest | null {
  const manifest = record(value)
  if (!manifest || !hasOnlyKeys(manifest, ['apiVersion', 'id', 'name', 'version', 'capabilities', 'entry', 'styles']))
    return null
  const { apiVersion, id, version } = manifest
  const name = cleanText(manifest.name, 80)
  if (!isPluginId(id) || !name
    || typeof version !== 'string' || version.length > 48
    || !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(version))
    return null

  const capabilities = record(manifest.capabilities)
  if (apiVersion === EXTENSION_PLUGIN_API_VERSION || apiVersion === FRAME_PLUGIN_API_VERSION) {
    const extension = record(capabilities?.extension)
    const { entry } = manifest
    if (!capabilities || !hasOnlyKeys(capabilities, ['extension']) || !extension
      || !hasOnlyKeys(extension, ['surfaces', 'permissions', ...(apiVersion === FRAME_PLUGIN_API_VERSION ? ['network'] : [])]) || typeof entry !== 'string'
      || entry.length === 0)
      return null
    const { surfaces, permissions } = extension
    if (!Array.isArray(surfaces) || surfaces.length > extensionSurfaces.length || !surfaces.every(isExtensionSurface)
      || !Array.isArray(permissions) || permissions.length > extensionPermissions.length || !permissions.every(isExtensionPermission)
      || new Set(surfaces).size !== surfaces.length || new Set(permissions).size !== permissions.length)
      return null
    if (surfaces.length === 0 && (apiVersion !== FRAME_PLUGIN_API_VERSION || !permissions.includes('window.open')))
      return null
    const grant = { extension: { surfaces, permissions } }
    const { styles } = manifest
    if (apiVersion === FRAME_PLUGIN_API_VERSION) {
      const { network } = extension
      if ((styles !== undefined && typeof styles !== 'string') || (network !== undefined && typeof network !== 'boolean'))
        return null
      if (Buffer.byteLength(JSON.stringify(manifest)) > FRAME_PACKAGE_LIMIT)
        return null
      return { apiVersion, id, name, version, entry, styles, capabilities: { extension: { surfaces, permissions, network } } }
    }
    if (styles !== undefined || Buffer.byteLength(entry) > ENTRY_LIMIT
      || permissions.some(permission => permission !== 'appearance.theme' && permission !== 'playback.control'))
      return null
    return { apiVersion, id, name, version, entry, capabilities: grant }
  }

  if (apiVersion !== MUSIC_PLUGIN_API_VERSION || manifest.entry !== undefined || manifest.styles !== undefined)
    return null
  const provider = record(capabilities?.musicProvider)
  if (!capabilities || !hasOnlyKeys(capabilities, ['musicProvider']) || !provider
    || !hasOnlyKeys(provider, ['origin', 'search', 'audio', 'quality', 'lyrics']))
    return null

  const origin = publicOrigin(provider.origin)
  const { search, audio, quality, lyrics } = provider
  if (!origin || !endpoint(search) || !endpoint(audio) || !audioQuality(quality)
    || (lyrics !== undefined && !endpoint(lyrics)))
    return null
  return {
    apiVersion,
    id,
    name,
    version,
    capabilities: { musicProvider: { origin, search, audio, quality, ...(lyrics ? { lyrics } : {}) } },
  }
}
