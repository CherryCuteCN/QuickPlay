// Icons for the player capsule. `clientBundleIcons` reads this list because the
// packaged CSP blocks the Iconify API.

export const playerIcons = [
  'i-lucide-play',
  'i-lucide-pause',
  'i-lucide-skip-back',
  'i-lucide-skip-forward',
  'i-lucide-music',
  'i-lucide-x',
  // The quality control: a gauge button, a locked row, and the plan badges.
  'i-lucide-audio-lines',
  'i-lucide-lock',
  'i-lucide-crown',
  'i-lucide-check',
] as const

export function playerBundleIcons(): string[] {
  return [...playerIcons]
}
