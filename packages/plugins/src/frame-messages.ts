import type { ExtensionEffect } from './extensions.js'

export type PluginUiMessage =
  | { type: 'resize', height: number }
  | { type: 'invoke', id: number, effect: ExtensionEffect }

export function parsePluginUiMessage(value: unknown): PluginUiMessage | null {
  if (!value || typeof value !== 'object')
    return null
  const message = value as Record<string, unknown>
  if (message.type === 'resize') {
    if (typeof message.height !== 'number' || !Number.isFinite(message.height))
      return null
    return { type: 'resize', height: Math.round(Math.min(640, Math.max(120, message.height))) }
  }
  if (message.type !== 'invoke' || typeof message.id !== 'number' || !Number.isSafeInteger(message.id)
    || message.id < 1 || !message.effect || typeof message.effect !== 'object')
    return null
  const { type, value: parameter } = message.effect as Record<string, unknown>
  if (type === 'appearance.theme' && (parameter === 'system' || parameter === 'light' || parameter === 'dark'))
    return { type: 'invoke', id: message.id, effect: { type, value: parameter } }
  if (type === 'playback.control' && (parameter === 'play' || parameter === 'pause' || parameter === 'toggle'
    || parameter === 'next' || parameter === 'previous'))
    return { type: 'invoke', id: message.id, effect: { type, value: parameter } }
  return null
}
