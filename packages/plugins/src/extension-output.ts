import type { ExtensionBlock, ExtensionEffect, ExtensionOutput, ExtensionPermission, ExtensionState } from './extensions.js'
import { cleanText, hasOnlyKeys, record } from './manifest.js'

export const EXTENSION_OUTPUT_LIMIT = 16 * 1024
export const EXTENSION_ACTION = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/

function parseBlock(value: unknown): ExtensionBlock | null {
  const block = record(value)
  if (!block)
    return null
  if (block.type === 'text' && hasOnlyKeys(block, ['type', 'text'])) {
    const text = cleanText(block.text, 1024)
    return text ? { type: 'text', text } : null
  }
  if (block.type === 'button' && hasOnlyKeys(block, ['type', 'label', 'action'])) {
    const label = cleanText(block.label, 100)
    if (label && typeof block.action === 'string' && EXTENSION_ACTION.test(block.action))
      return { type: 'button', label, action: block.action }
  }
  return null
}

function parseState(value: unknown): ExtensionState | null {
  const state = record(value)
  if (!state || Object.keys(state).length > 24)
    return null
  const result: ExtensionState = Object.create(null) as ExtensionState
  for (const [key, field] of Object.entries(state)) {
    if (!EXTENSION_ACTION.test(key) || !(field === null || typeof field === 'boolean'
      || (typeof field === 'number' && Number.isFinite(field))
      || (typeof field === 'string' && field.length <= 256)))
      return null
    result[key] = field
  }
  return result
}

export function parseEffect(value: unknown, permissions: readonly ExtensionPermission[]): ExtensionEffect | null {
  const effect = record(value)
  if (!effect || !hasOnlyKeys(effect, ['type', 'value']))
    return null
  const { type, value: parameter } = effect
  if (type === 'appearance.theme' && permissions.includes(type)
    && (parameter === 'system' || parameter === 'light' || parameter === 'dark'))
    return { type, value: parameter }
  if (type === 'playback.control' && permissions.includes(type)
    && (parameter === 'play' || parameter === 'pause' || parameter === 'toggle' || parameter === 'next' || parameter === 'previous'))
    return { type, value: parameter }
  return null
}

export function parseExtensionOutput(
  serialized: unknown,
  permissions: readonly ExtensionPermission[],
  triggeredByAction: boolean,
): ExtensionOutput | null {
  if (typeof serialized !== 'string' || Buffer.byteLength(serialized) > EXTENSION_OUTPUT_LIMIT)
    return null
  let body: Record<string, unknown> | null
  try {
    body = record(JSON.parse(serialized) as unknown)
  }
  catch {
    return null
  }
  if (!body || !hasOnlyKeys(body, ['blocks', 'state', 'effect']) || !Array.isArray(body.blocks) || body.blocks.length > 24)
    return null
  const blocks: ExtensionBlock[] = []
  const actions = new Set<string>()
  for (const raw of body.blocks) {
    const block = parseBlock(raw)
    if (!block)
      return null
    if (block.type === 'button') {
      if (actions.has(block.action))
        return null
      actions.add(block.action)
    }
    blocks.push(block)
  }
  const state = body.state === undefined ? undefined : parseState(body.state)
  const effect = body.effect === undefined ? undefined : triggeredByAction && parseEffect(body.effect, permissions)
  if (state === null || effect === null || effect === false)
    return null
  return { blocks, state, effect }
}
