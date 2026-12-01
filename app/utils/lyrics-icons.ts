// Icons for the lyrics overlay and the capsule button that opens it. The packaged
// CSP blocks the Iconify API, so `clientBundleIcons` has to list these.

export const lyricsIcons = [
  'i-lucide-captions',
  'i-lucide-minus',
  'i-lucide-plus',
  'i-lucide-lock',
  'i-lucide-lock-open',
  'i-lucide-x',
] as const

export function lyricsBundleIcons(): string[] {
  return [...lyricsIcons]
}
