import type { ExtensionUpdate } from '@quickplay/plugins'

export const update: ExtensionUpdate = ({ surface, action, state }) => {
  const presses = Number(state.presses ?? 0) + (action === 'count' ? 1 : 0)
  if (surface === 'settings.appearance') {
    return {
      blocks: [
        { type: 'text', text: 'Apply a QuickPlay theme from this plugin panel.' },
        { type: 'button', label: 'Dark theme', action: 'dark' },
        { type: 'button', label: 'Use system theme', action: 'system' },
      ],
      effect: action === 'dark' || action === 'system' ? { type: 'appearance.theme', value: action } : undefined,
    }
  }
  return {
    blocks: [
      { type: 'text', text: `Button pressed ${presses} times in this session.` },
      { type: 'button', label: 'Count a press', action: 'count' },
      { type: 'button', label: 'Toggle playback', action: 'toggle' },
    ],
    state: { presses },
    effect: action === 'toggle' ? { type: 'playback.control', value: 'toggle' } : undefined,
  }
}
