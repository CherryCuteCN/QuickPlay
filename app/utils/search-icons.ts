// Icons for the search palette. `clientBundleIcons` reads this list because
// the packaged CSP blocks the Iconify API.

export const searchKindTabs = [
  { id: 'song', icon: 'i-lucide-music' },
  { id: 'artist', icon: 'i-lucide-user' },
  { id: 'playlist', icon: 'i-lucide-list-music' },
] as const

export const searchChromeIcons = [
  'i-lucide-search',
  'i-lucide-x',
  'i-lucide-search-x',
  'i-lucide-wifi-off',
  'i-lucide-arrow-left',
  'i-lucide-chevron-right',
  'i-lucide-disc-3',
  'i-lucide-play',
] as const

export function searchBundleIcons(): string[] {
  return [
    ...searchChromeIcons,
    ...searchKindTabs.map(tab => tab.icon),
  ]
}
