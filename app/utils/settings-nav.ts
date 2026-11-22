export const settingsNav = [
  { label: '外观', icon: 'i-lucide-palette', to: '/settings/appearance' },
  { label: '提供商', icon: 'i-lucide-blocks', to: '/settings/providers' },
  { label: '关于', icon: 'i-lucide-info', to: '/settings/about' },
] as const

export const settingsHome = settingsNav[0].to

// Positive means the next page sits lower in the sidebar.
export function settingsDirection(from: string, to: string): number {
  const previous = settingsNav.findIndex(item => item.to === from)
  const next = settingsNav.findIndex(item => item.to === to)
  if (previous < 0 || next < 0 || previous === next)
    return 1
  return next > previous ? 1 : -1
}

export function clientBundleIcons(): string[] {
  return settingsNav.map(item => item.icon.replace(/^i-/, '').replace('-', ':'))
}
