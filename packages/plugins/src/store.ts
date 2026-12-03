import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync,
  readSync, renameSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { EXTENSION_PLUGIN_API_VERSION, FRAME_PLUGIN_API_VERSION, MUSIC_PLUGIN_API_VERSION, isPluginId, type InstalledPlugin, type PluginId, type PluginMutationResult } from './index.js'
import { parsePluginUiRequest } from './frame-messages.js'
import { FRAME_PACKAGE_LIMIT, MANIFEST_LIMIT, PACKAGE_LIMIT, parseManifest, PLUGIN_LIMIT, record, type MusicPluginManifest, type PluginManifest } from './manifest.js'

const STATE_FILE = 'plugin.json'
const DATA_FILE = 'data.json'
const DATA_LIMIT = 16 * 1024
const DATA_KEYS = 32
const STATE_LIMIT = FRAME_PACKAGE_LIMIT + 128

function readPluginJson(path: string, limit: number): { data: unknown, size: number } {
  if (!lstatSync(path).isFile())
    throw new Error('Expected a regular plugin file')
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > limit)
      throw new Error('Invalid plugin file size or type')
    const bytes = Buffer.alloc(limit + 1)
    let count = 0
    while (count < bytes.length) {
      const read = readSync(fd, bytes, count, bytes.length - count, null)
      if (read === 0)
        break
      count += read
    }
    if (count > limit)
      throw new Error('Plugin file too large')
    return { data: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, count))) as unknown, size: count }
  }
  finally {
    closeSync(fd)
  }
}

interface PluginEntry {
  manifest: PluginManifest
  access: AbortController | null
}

function publicEntry({ manifest, access }: PluginEntry): InstalledPlugin {
  const common = { id: manifest.id, name: manifest.name, version: manifest.version, enabled: access !== null }
  if (manifest.apiVersion === FRAME_PLUGIN_API_VERSION)
    return { ...common, lyrics: false, extension: { ...manifest.capabilities.extension, runtime: 'frame' } }
  if (manifest.apiVersion === EXTENSION_PLUGIN_API_VERSION)
    return { ...common, lyrics: false, extension: manifest.capabilities.extension }
  const provider = manifest.capabilities.musicProvider
  return { ...common, origin: provider.origin, lyrics: provider.lyrics !== undefined }
}

export interface ActivePlugin<Manifest extends PluginManifest = PluginManifest> {
  manifest: Manifest
  signal: AbortSignal
}

export class PluginStore {
  private readonly entries = new Map<PluginId, PluginEntry>()

  constructor(private readonly root: string) {
    try {
      this.ensureRoot()
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (this.entries.size >= PLUGIN_LIMIT)
          break
        if (!entry.isDirectory() || !isPluginId(entry.name))
          continue
        try {
          const state = record(readPluginJson(join(root, entry.name, STATE_FILE), STATE_LIMIT).data)
          const manifest = parseManifest(state?.manifest)
          if (manifest?.id === entry.name && typeof state?.enabled === 'boolean')
            this.entries.set(entry.name, { manifest, access: state.enabled ? new AbortController() : null })
        }
        catch {
          // A malformed entry must not prevent other providers or the app from starting.
        }
      }
    }
    catch {
      // A missing or unavailable root can be retried by the next installation.
    }
  }

  private ensureRoot(): void {
    mkdirSync(this.root, { recursive: true, mode: 0o700 })
    if (!lstatSync(this.root).isDirectory())
      throw new Error('Invalid plugin directory')
  }

  private save(directory: string, manifest: PluginManifest, enabled: boolean): void {
    this.writeJson(directory, STATE_FILE, JSON.stringify({ manifest, enabled }))
  }

  private writeJson(directory: string, name: string, json: string): void {
    const temporary = join(directory, `state-${randomUUID()}.tmp`)
    try {
      writeFileSync(temporary, json, { flag: 'wx', mode: 0o600 })
      renameSync(temporary, join(directory, name))
    }
    finally {
      try { unlinkSync(temporary) }
      catch { /* The temporary name is absent after a successful rename. */ }
    }
  }

  list(): InstalledPlugin[] {
    return [...this.entries.values()].map(publicEntry).sort((left, right) => left.name.localeCompare(right.name))
  }

  active(id: PluginId): ActivePlugin | null {
    const entry = this.entries.get(id)
    return entry?.access ? { manifest: entry.manifest, signal: entry.access.signal } : null
  }

  activeMusic(id: PluginId): ActivePlugin<MusicPluginManifest> | null {
    const active = this.active(id)
    if (active?.manifest.apiVersion !== MUSIC_PLUGIN_API_VERSION)
      return null
    return { manifest: active.manifest, signal: active.signal }
  }

  install(path: string): PluginMutationResult {
    let manifest: PluginManifest | null
    try {
      const { data, size } = readPluginJson(path, FRAME_PACKAGE_LIMIT)
      manifest = parseManifest(data)
      if (manifest?.apiVersion === MUSIC_PLUGIN_API_VERSION && size > MANIFEST_LIMIT)
        return { status: 'invalid' }
      if (manifest?.apiVersion === EXTENSION_PLUGIN_API_VERSION && size > PACKAGE_LIMIT)
        return { status: 'invalid' }
    }
    catch {
      return { status: 'invalid' }
    }
    if (!manifest)
      return { status: 'invalid' }
    if (this.entries.has(manifest.id))
      return { status: 'duplicate' }
    if (this.entries.size >= PLUGIN_LIMIT)
      return { status: 'limit' }
    const directory = join(this.root, manifest.id)
    let staging: string | undefined
    try {
      this.ensureRoot()
      staging = mkdtempSync(join(this.root, '.install-'))
      this.save(staging, manifest, false)
      renameSync(staging, directory)
      staging = undefined
    }
    catch {
      return { status: 'storage' }
    }
    finally {
      if (staging)
        this.cleanDirectory(staging)
    }
    this.entries.set(manifest.id, { manifest, access: null })
    return { status: 'ok', plugins: this.list() }
  }

  setEnabled(id: PluginId, enabled: boolean): PluginMutationResult {
    const entry = this.entries.get(id)
    if (!entry)
      return { status: 'invalid' }
    if (enabled !== (entry.access !== null)) {
      try {
        this.ensureRoot()
        const directory = join(this.root, id)
        if (!lstatSync(directory).isDirectory())
          return { status: 'storage' }
        this.save(directory, entry.manifest, enabled)
      }
      catch {
        return { status: 'storage' }
      }
      entry.access?.abort()
      entry.access = enabled ? new AbortController() : null
    }
    return { status: 'ok', plugins: this.list() }
  }

  remove(id: PluginId): PluginMutationResult {
    const entry = this.entries.get(id)
    if (!entry)
      return { status: 'invalid' }
    const directory = join(this.root, id)
    const removed = join(this.root, `.removed-${randomUUID()}`)
    try {
      this.ensureRoot()
      if (!lstatSync(directory).isDirectory())
        return { status: 'storage' }
      renameSync(directory, removed)
    }
    catch {
      return { status: 'storage' }
    }
    entry.access?.abort()
    this.entries.delete(id)
    this.cleanDirectory(removed)
    return { status: 'ok', plugins: this.list() }
  }

  data(id: PluginId, raw: unknown): boolean | string | null {
    const request = parsePluginUiRequest(raw)
    const active = this.active(id)
    if (!request || active?.manifest.apiVersion !== FRAME_PLUGIN_API_VERSION
      || !active.manifest.capabilities.extension.permissions.includes('storage')
      || (request.type !== 'storage.get' && request.type !== 'storage.set' && request.type !== 'storage.remove'))
      return null

    const directory = join(this.root, id)
    try {
      this.ensureRoot()
      if (!lstatSync(directory).isDirectory())
        return null
      let stored: Record<string, unknown>
      try {
        stored = record(readPluginJson(join(directory, DATA_FILE), DATA_LIMIT).data) ?? {}
      }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
          return null
        stored = {}
      }
      const data = Object.assign(Object.create(null) as Record<string, unknown>, stored)
      if (request.type === 'storage.get') {
        const value = data[request.key]
        return typeof value === 'string' ? value : null
      }
      if (request.type === 'storage.set')
        data[request.key] = request.value
      else
        delete data[request.key]
      const json = JSON.stringify(data)
      if (Object.keys(data).length > DATA_KEYS || Buffer.byteLength(json) > DATA_LIMIT)
        return false
      this.writeJson(directory, DATA_FILE, json)
      return true
    }
    catch {
      return null
    }
  }

  private cleanDirectory(directory: string): void {
    try { unlinkSync(join(directory, STATE_FILE)) }
    catch { /* The state may never have been written. */ }
    try { unlinkSync(join(directory, DATA_FILE)) }
    catch { /* Plugins may have no stored data. */ }
    try { rmdirSync(directory) }
    catch { /* Leave unrelated files in the directory. */ }
  }
}
