import { expect, it, vi } from 'vitest'
import { providerIds } from '@quickplay/providers/registry'
import type { IpcMainInvokeEvent, WebContents } from 'electron'
import { registerRendererContents } from '../../electron/modules/host/ipc'
import { installProviders, providerCatalog } from '../../electron/modules/providers'
import { installProvidersPreload } from '../../electron/modules/providers/preload'

const ipc = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  invoke: vi.fn(),
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => ipc.handlers.set(channel, handler),
  },
  ipcRenderer: { invoke: ipc.invoke },
}))

vi.mock('../../electron/modules/plugins/main.js', () => ({ pluginStore: vi.fn() }))
vi.mock('../../electron/modules/host/url.js', () => ({ isRendererUrl: () => true }))

it('connects every registered provider to the catalog and shared preload interface', async () => {
  installProviders()
  const mainFrame = { url: 'app://quickplay/' }
  const sender = { mainFrame, isDestroyed: () => false } as unknown as WebContents
  const event = { sender, senderFrame: mainFrame } as unknown as IpcMainInvokeEvent
  registerRendererContents(sender, 'player')

  ipc.invoke.mockImplementation(async (channel: string, ...args: unknown[]) => {
    const handler = ipc.handlers.get(channel)
    if (!handler)
      throw new Error(`Missing IPC handler for ${channel}`)
    return handler(event, ...args)
  })

  const bridges = installProvidersPreload()
  expect(Object.keys(bridges)).toEqual(providerIds)
  expect(providerCatalog('search').providers).toEqual(providerIds)
  expect(providerCatalog('library').providers).toEqual(providerIds)

  for (const bridge of Object.values(bridges)) {
    await expect(bridge.cachedStatus()).resolves.toBeNull()
    await expect(bridge.qualities('invalid/id')).resolves.toBeNull()
    await expect(bridge.play('invalid/id', 'lossless')).resolves.toBeNull()
    await expect(bridge.highlight('invalid/id')).resolves.toBeNull()
  }

  await expect(bridges.netease.qualities('QQTrack123')).resolves.toBeNull()
})
