import type { ExtensionEffect, PluginUiRequest } from './extensions.js'

export const PLUGIN_STORAGE_KEY = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/
export const PLUGIN_STORAGE_VALUE_LIMIT = 2048

export function isPluginStorageKey(value: unknown): value is string {
  return typeof value === 'string' && PLUGIN_STORAGE_KEY.test(value) && value.trimEnd() === value
}

function fields(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

export function parsePluginEffect(value: unknown): ExtensionEffect | null {
  const effect = fields(value)
  if (!effect || Object.keys(effect).length !== 2)
    return null
  const { type, value: parameter } = effect
  if (type === 'appearance.theme' && (parameter === 'system' || parameter === 'light' || parameter === 'dark'))
    return { type, value: parameter }
  if (type === 'playback.control' && (parameter === 'play' || parameter === 'pause' || parameter === 'toggle'
    || parameter === 'next' || parameter === 'previous' || parameter === 'stop' || parameter === 'cycleMode'))
    return { type, value: parameter }
  if (type === 'playback.seek' && typeof parameter === 'number' && Number.isSafeInteger(parameter) && parameter >= 0 && parameter <= 86_400_000)
    return { type, value: parameter }
  if (type === 'playback.volume' && typeof parameter === 'number' && Number.isFinite(parameter) && parameter >= 0 && parameter <= 1)
    return { type, value: parameter }
  if (type === 'playback.mode' && (parameter === 'order' || parameter === 'all' || parameter === 'one' || parameter === 'shuffle'))
    return { type, value: parameter }
  return null
}

export function parsePluginUiRequest(value: unknown): PluginUiRequest | null {
  const request = fields(value)
  if (!request)
    return null
  const { type, width, height, key, value: data } = request
  const count = Object.keys(request).length
  if (type === 'app.info' || type === 'appearance.read' || type === 'playback.read' || type === 'window.open' || type === 'window.close')
    return count === 1 ? { type } : null
  if (type === 'window.resize' && count === 3 && typeof width === 'number' && Number.isSafeInteger(width)
    && typeof height === 'number' && Number.isSafeInteger(height)
    && width >= 320 && width <= 1200 && height >= 240 && height <= 900)
    return { type, width, height }
  if (isPluginStorageKey(key)) {
    if ((type === 'storage.get' || type === 'storage.remove') && count === 2)
      return { type, key }
    if (type === 'storage.set' && count === 3 && typeof data === 'string' && data.length <= PLUGIN_STORAGE_VALUE_LIMIT)
      return { type, key, value: data }
  }
  return null
}

export type PluginUiMessage =
  | { type: 'resize', height: number }
  | { type: 'invoke', id: number, effect: ExtensionEffect }

export function parsePluginUiMessage(value: unknown): PluginUiMessage | null {
  const message = fields(value)
  if (!message)
    return null
  if (message.type === 'resize') {
    if (typeof message.height !== 'number' || !Number.isFinite(message.height))
      return null
    return { type: 'resize', height: Math.round(Math.min(640, Math.max(120, message.height))) }
  }
  if (message.type !== 'invoke' || typeof message.id !== 'number' || !Number.isSafeInteger(message.id) || message.id < 1)
    return null
  const effect = parsePluginEffect(message.effect)
  return effect ? { type: 'invoke', id: message.id, effect } : null
}
