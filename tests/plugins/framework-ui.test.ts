import { runInNewContext } from 'node:vm'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { parsePluginUiMessage } from '@quickplay/plugins'
import { parseEffect, parseManifest } from '@quickplay/plugins/host'
import { physicalPluginBounds } from '../../electron/modules/plugins/frame-bounds'
import { pluginFrameHtml } from '../../electron/modules/plugins/frame-document'
import { isDedicatedPluginProcess, pluginUiCsp, pluginUiRequestAllowed, pluginUiResource } from '../../electron/modules/plugins/frame-policy'

const token = 'a'.repeat(48)
const url = `app://plugin-ui/${token}/`
const other = `app://plugin-ui/${'b'.repeat(48)}/`
const grant = { surfaces: ['settings.plugins'], permissions: ['appearance.theme'] } as const

describe('framework plugin isolation', () => {
  it('limits frame navigation and bundle assets to one live document on the plugin origin', () => {
    expect(pluginUiResource(`${url}entry.js`)).toEqual({ token, asset: 'entry.js' })
    expect(pluginUiResource(`${url}entry.js?redirect=yes`)).toBeNull()
    expect(pluginUiResource(`https://plugin-ui/${token}/`)).toBeNull()
    expect(pluginUiRequestAllowed(url, '', 'mainFrame', token)).toBe(true)
    expect(pluginUiRequestAllowed(url, '', 'subFrame', token)).toBe(false)
    expect(pluginUiRequestAllowed(other, '', 'mainFrame', token)).toBe(false)
    expect(pluginUiRequestAllowed(`${url}entry.js`, url, 'script', token)).toBe(true)
    expect(pluginUiRequestAllowed(`${url}style.css`, url, 'stylesheet', token)).toBe(true)
    expect(pluginUiRequestAllowed(`${other}entry.js`, url, 'script', token)).toBe(false)
    expect(pluginUiRequestAllowed('file:///Users/example/secret', url, 'xhr', token)).toBe(false)
    expect(pluginUiRequestAllowed('http://127.0.0.1:9000', url, 'xhr', token)).toBe(false)
    expect(pluginUiRequestAllowed('https://example.com/tracker', '', 'image', token)).toBe(false)
    expect(pluginUiRequestAllowed('app://localhost/settings/plugins', url, 'mainFrame', token)).toBe(false)
    expect(pluginUiRequestAllowed('data:image/png;base64,AQ==', url, 'image', token)).toBe(true)
    expect(pluginUiRequestAllowed('blob:null/example', url, 'other', token)).toBe(true)
    expect(pluginUiRequestAllowed(`${url}fetch`, url, 'xhr', token)).toBe(true)
    expect(pluginUiRequestAllowed(`${url}fetch`, `${url}#plugin-route`, 'xhr', token)).toBe(true)
    expect(pluginUiRequestAllowed(`${url}fetch`, other, 'xhr', token)).toBe(false)
    expect(pluginUiRequestAllowed(`${url}fetch`, '', 'xhr', token)).toBe(false)
    expect(pluginUiRequestAllowed(`${url}fetch`, url, 'subFrame', token)).toBe(false)
  })

  it('restricts the frame document and validates all host messages', () => {
    const csp = pluginUiCsp('test-nonce', true)
    expect(csp).toContain("script-src 'nonce-test-nonce' blob: 'unsafe-eval'")
    expect(csp).toContain('sandbox allow-scripts')
    expect(csp).toContain('connect-src app://plugin-ui data: blob:')
    expect(csp).toContain('worker-src blob:')
    expect(pluginUiCsp('test-nonce')).toContain('connect-src data: blob:')
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).not.toContain('allow-same-origin')
    expect(parsePluginUiMessage({ type: 'resize', height: 9999 })).toEqual({ type: 'resize', height: 640 })
    expect(parsePluginUiMessage({ type: 'resize', height: Number.NaN })).toBeNull()
    expect(parsePluginUiMessage({ type: 'invoke', id: 1, effect: { type: 'openExternal', value: 'file:///x' } })).toBeNull()
    expect(parseEffect({ type: 'appearance.theme', value: 'dark' }, [])).toBeNull()
    expect(parseEffect({ type: 'playback.seek', value: 1200 }, ['playback.control'])).toEqual({ type: 'playback.seek', value: 1200 })
    expect(parseEffect({ type: 'playback.seek', value: -1 }, ['playback.control'])).toBeNull()
    expect(parseEffect({ type: 'playback.volume', value: 1.01 }, ['playback.control'])).toBeNull()
    expect(parseEffect({ type: 'playback.mode', value: 'shuffle' }, ['playback.read'])).toBeNull()
  })

  it('requires the plugin renderer to have a known process of its own', () => {
    expect(isDedicatedPluginProcess(200, 100, [100, 300])).toBe(true)
    expect(isDedicatedPluginProcess(100, 100, [100])).toBe(false)
    expect(isDedicatedPluginProcess(200, 100, [100, 200])).toBe(false)
    expect(isDedicatedPluginProcess(0, 100, [])).toBe(false)
    expect(isDedicatedPluginProcess(200, 0, [])).toBe(false)
  })

  it('keeps a scaled native view within the host content rectangle', () => {
    expect(physicalPluginBounds({ x: 20, y: 40, width: 400, height: 300 }, 1.25, 600, 400))
      .toEqual({ x: 25, y: 50, width: 500, height: 350 })
    expect(physicalPluginBounds({ x: -10, y: 10, width: 20, height: 5 }, 1, 100, 100))
      .toEqual({ x: 0, y: 10, width: 10, height: 5 })
    expect(physicalPluginBounds({ x: 100, y: 2, width: 50, height: 20 }, 1, 100, 100)).toBeNull()
    expect(physicalPluginBounds({ x: Number.NaN, y: 2, width: 50, height: 20 }, 1, 100, 100)).toBeNull()
  })

  it('uses ordinary window.fetch for public HTTPS without requiring the application API bridge', async () => {
    const html = pluginFrameHtml('test-nonce', true, false)
    const script = html.match(/<script nonce="test-nonce">([\s\S]*?)<\/script>/)?.[1]
    const nativeFetch = async (target: URL, options: RequestInit) => {
      expect(target.href).toBe(`${url}fetch`)
      expect(options.credentials).toBe('omit')
      const [metadata, body] = (await (options.body as Blob).text()).split('\n')
      expect(JSON.parse(metadata!)).toMatchObject({ method: 'POST', url: 'https://example.com/submit' })
      expect(body).toBe('example body')
      return new Response('remote response', { headers: { 'x-quickplay-response-url': 'https://example.com/submit' } })
    }
    const context = {
      parent: {},
      location: { href: url },
      window: { addEventListener() {} },
      fetch: nativeFetch as typeof fetch,
      Request,
      URL,
      Blob,
    }
    runInNewContext(script!, context)
    const reply = await context.fetch('https://example.com/submit', { method: 'POST', body: 'example body' })
    expect(reply.url).toBe('https://example.com/submit')
    expect(await reply.text()).toBe('remote response')
    await expect(context.fetch('http://127.0.0.1/')).rejects.toThrow('public HTTPS')
  })

  it('accepts a bundled Vue UI and its own CSS without embedding plugin text in the host document', async () => {
    const bundle = await build({
      entryPoints: ['examples/plugins/vue-panel/plugin.ts'],
      outdir: 'dist',
      platform: 'browser',
      format: 'iife',
      bundle: true,
      write: false,
      minify: true,
    })
    const manifest = parseManifest({
      apiVersion: 3,
      id: 'plugin-vue-ui',
      name: 'Vue UI',
      version: '1.0.0',
      capabilities: { extension: grant },
      entry: bundle.outputFiles.find(file => file.path.endsWith('.js'))?.text,
      styles: bundle.outputFiles.find(file => file.path.endsWith('.css'))?.text,
    })
    expect(manifest?.apiVersion).toBe(3)
    expect(manifest).toHaveProperty('styles', expect.stringContaining('padding'))
    expect(manifest).toHaveProperty('entry', expect.stringContaining('Vue Workbench'))
    expect(pluginFrameHtml('nonce', false, true))
      .not.toContain('Vue Workbench')
  })
})
