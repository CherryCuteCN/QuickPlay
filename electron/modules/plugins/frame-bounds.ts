import type { PluginUiBounds } from '@quickplay/plugins'

export function physicalPluginBounds(value: unknown, zoom: number, width: number, height: number): PluginUiBounds | null {
  if (!value || typeof value !== 'object' || !Number.isFinite(zoom) || zoom <= 0)
    return null
  const { x, y, width: viewWidth, height: viewHeight } = value as Record<string, unknown>
  if (typeof x !== 'number' || typeof y !== 'number' || typeof viewWidth !== 'number' || typeof viewHeight !== 'number'
    || ![x, y, viewWidth, viewHeight].every(Number.isFinite))
    return null
  const left = Math.max(0, Math.ceil(x * zoom))
  const top = Math.max(0, Math.ceil(y * zoom))
  const right = Math.min(width, Math.floor((x + viewWidth) * zoom))
  const bottom = Math.min(height, Math.floor((y + viewHeight) * zoom))
  if (right <= left || bottom <= top)
    return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}
