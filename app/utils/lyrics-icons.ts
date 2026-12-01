// Icons for the lyrics overlay, the capsule button that opens it, and the settings
// page that styles it. The packaged CSP blocks the Iconify API, so
// `clientBundleIcons` has to list these.

export const lyricsIcons = [
  'i-lucide-captions',
  'i-lucide-folder-open',
  'i-lucide-minus',
  'i-lucide-plus',
  'i-lucide-lock',
  'i-lucide-lock-open',
  'i-lucide-x',
] as const

export function lyricsBundleIcons(): string[] {
  return [...lyricsIcons]
}
