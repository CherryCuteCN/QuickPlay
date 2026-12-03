// Icons for the library sheet. `clientBundleIcons` reads this list because the
// packaged CSP blocks the Iconify API.

import type { LibrarySection } from '../../shared/library'

export const libraryShelves: readonly { id: LibrarySection, icon: string, labelKey: string }[] = [
  // The clock reads as "what I played", the heart as "what I kept", and the
  // list glyph as "what I built" — the three shelves in the order a listener
  // reaches for them.
  { id: 'recent', icon: 'i-lucide-history', labelKey: 'library.shelves.recent' },
  { id: 'liked', icon: 'i-lucide-heart', labelKey: 'library.shelves.liked' },
  { id: 'playlists', icon: 'i-lucide-list-music', labelKey: 'library.shelves.playlists' },
]

export const libraryChromeIcons = [
  // Panel chrome: close, the two edge handles, and the back control.
  'i-lucide-x',
  'i-lucide-panel-left',
  'i-lucide-panel-right',
  'i-lucide-arrow-left',
  'i-lucide-chevron-right',
  // The platform chip and the platform menu's selected row.
  'i-lucide-chevron-down',
  'i-lucide-check',
  'i-lucide-radio',
  // Row and empty states.
  'i-lucide-music',
  'i-lucide-clock',
  'i-lucide-wifi-off',
  'i-lucide-log-in',
  'i-lucide-list-x',
] as const

export function libraryBundleIcons(): string[] {
  return [
    ...libraryChromeIcons,
    ...libraryShelves.map(shelf => shelf.icon),
  ]
}
