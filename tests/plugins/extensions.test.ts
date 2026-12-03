import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ExtensionInput } from '@quickplay/plugins'
import { parseManifest, PluginStore, runExtension, type ExtensionPluginManifest } from '@quickplay/plugins/host'
import { parseExtensionOutput } from '../../packages/plugins/src/extension-output'

const directory = mkdtempSync(join(tmpdir(), 'quickplay-extension-test-'))
const worker = join(directory, 'plugin-worker.cjs')
const input: ExtensionInput = { surface: 'settings.plugins', action: null, state: {} }

const raw = {
  apiVersion: 2,
  id: 'plugin-panels',
  name: 'Panels',
  version: '1.0.0',
  capabilities: {
    extension: { surfaces: ['settings.plugins'], permissions: ['appearance.theme'] },
  },
}

function manifest(entry: string): ExtensionPluginManifest {
  return parseManifest({ ...raw, entry }) as ExtensionPluginManifest
}

function invoke(entry: string, request = input, signal = new AbortController().signal) {
  return runExtension(worker, { manifest: manifest(entry), signal }, request)
}

beforeAll(async () => {
  await build({
    entryPoints: [fileURLToPath(new URL('../../packages/plugins/src/worker.ts', import.meta.url))],
    outfile: worker,
    platform: 'node',
    format: 'cjs',
    bundle: true,
    minify: true,
  })
})

afterAll(() => rmSync(directory, { recursive: true, force: true }))

describe('extension packages and output', () => {
  it('requires known surfaces and permissions and exposes neither code nor music capability in the settings list', () => {
    const entry = 'var QuickPlayExtension = { update: () => ({ blocks: [] }) };'
    expect(parseManifest({ ...raw, entry, capabilities: { extension: { surfaces: ['other.page'], permissions: [] } } })).toBeNull()
    expect(parseManifest({ ...raw, entry, capabilities: { extension: { surfaces: ['settings.plugins'], permissions: ['fs.read'] } } })).toBeNull()
    const path = join(directory, 'extension.quickplay-plugin.json')
    writeFileSync(path, JSON.stringify({ ...raw, entry }))
    const root = join(directory, 'installed')
    const store = new PluginStore(root)
    const { id } = manifest(entry)
    expect(store.install(path)).toMatchObject({ status: 'ok', plugins: [{ enabled: false, extension: raw.capabilities.extension }] })
    expect(store.list()[0]).not.toHaveProperty('entry')
    expect(store.setEnabled(id, true)).toMatchObject({ status: 'ok' })
    expect(new PluginStore(root).active(id)?.manifest).toMatchObject({ apiVersion: 2, entry })
    expect(store.activeMusic(id)).toBeNull()
  })

  it('rejects raw markup blocks, commands without permission, and effects on page open', () => {
    expect(parseExtensionOutput('{"blocks":[{"type":"html","html":"<script></script>"}]}', [], false)).toBeNull()
    expect(parseExtensionOutput('{"blocks":[{"type":"button","label":"x","action":"y","href":"file:///x"}]}', [], false)).toBeNull()
    const output = JSON.stringify({ blocks: [], effect: { type: 'appearance.theme', value: 'dark' } })
    expect(parseExtensionOutput(output, [], true)).toBeNull()
    expect(parseExtensionOutput(output, ['appearance.theme'], false)).toBeNull()
    expect(parseExtensionOutput(output, ['appearance.theme'], true)?.effect).toEqual({ type: 'appearance.theme', value: 'dark' })
  })
})

describe('isolated extension worker', () => {
  it('runs a bundled TypeScript plugin and accepts only an authorized, action-triggered effect', async () => {
    const bundled = await build({
      entryPoints: [fileURLToPath(new URL('../../examples/plugins/panel/plugin.ts', import.meta.url))],
      format: 'iife',
      globalName: 'QuickPlayExtension',
      platform: 'neutral',
      bundle: true,
      write: false,
    })
    const entry = bundled.outputFiles[0]!.text
    const active = {
      manifest: { ...manifest(entry), capabilities: { extension: {
        surfaces: ['settings.appearance'], permissions: ['appearance.theme'],
      } } } satisfies ExtensionPluginManifest,
      signal: new AbortController().signal,
    }
    const opening: ExtensionInput = { ...input, surface: 'settings.appearance' }
    const view = await runExtension(worker, active, opening)
    expect(view?.blocks).toContainEqual({ type: 'button', label: 'Dark theme', action: 'dark' })
    expect(view?.effect).toBeUndefined()
    expect(await runExtension(worker, active, { ...opening, action: 'dark' })).toMatchObject({
      effect: { type: 'appearance.theme', value: 'dark' },
    })
    expect(await runExtension(worker, active, input)).toBeNull()
  })

  it('exposes no desktop, filesystem, process, or network API and kills an infinite loop', async () => {
    const entry = `var QuickPlayExtension = { update: () => ({
      blocks: [{ type: 'text', text: [
        typeof window, typeof document, typeof process, typeof require, typeof fetch,
        typeof WebSocket, typeof XMLHttpRequest, typeof Deno, typeof std, typeof os
      ].join(' ') }]
    }) };`
    expect((await invoke(entry))?.blocks).toEqual([
      { type: 'text', text: Array.from({ length: 10 }, () => 'undefined').join(' ') },
    ])
    expect(await invoke('var QuickPlayExtension = { update: () => { while (true) {} } };')).toBeNull()
  })

  it('limits plugin memory and output and revokes a running worker', async () => {
    expect(await invoke('var QuickPlayExtension = { update: () => ({ blocks: [], state: { x: "x".repeat(16 * 1024 * 1024) } }) };')).toBeNull()
    expect(await invoke('var QuickPlayExtension = { update: () => ({ blocks: [], state: { x: "x".repeat(20 * 1024) } }) };')).toBeNull()
    const controller = new AbortController()
    const pending = invoke('var QuickPlayExtension = { update: () => { while (true) {} } };', input, controller.signal)
    controller.abort()
    expect(await pending).toBeNull()
  })
})
