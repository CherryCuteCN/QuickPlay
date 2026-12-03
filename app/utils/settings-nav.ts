import { aboutExternalLinkIcon, aboutLinks } from './about-links'
import { lyricsBundleIcons } from './lyrics-icons'
import { libraryBundleIcons } from './library-icons'
import { playerBundleIcons } from './player-icons'
import { searchBundleIcons } from './search-icons'
import { THEME_OPTIONS } from './theme'

// Labels are i18n keys (see `i18n/locales/*/settings/shell.json`); the shell renders them
// through `t()`. Keep `to` stable — the Electron shell and the prerender
// config (`nuxt.config.ts`) both depend on these paths.
export const settingsNav = [
  { labelKey: 'settings.nav.appearance', icon: 'i-lucide-palette', to: '/settings/appearance' },
  { labelKey: 'settings.nav.quality', icon: 'i-lucide-audio-lines', to: '/settings/quality' },
  // Ordered by how often a user reaches for each page: the two look-and-sound
  // pages first, the floating card right after them. Its icon is the one the
  // capsule uses to open it.
  { labelKey: 'settings.nav.lyrics', icon: 'i-lucide-captions', to: '/settings/lyrics' },
  // The library sheet's placement and shelves, right after the other floating
  // surface: the two panels are configured together.
  { labelKey: 'settings.nav.library', icon: 'i-lucide-library', to: '/settings/library' },
  // Desktop output the app produces on its own, right after the surfaces it draws:
  // the banner is the one thing that appears outside every window.
  { labelKey: 'settings.nav.notify', icon: 'i-lucide-bell', to: '/settings/notify' },
  { labelKey: 'settings.nav.shortcuts', icon: 'i-lucide-keyboard', to: '/settings/shortcuts' },
  { labelKey: 'settings.nav.language', icon: 'i-lucide-languages', to: '/settings/language' },
  { labelKey: 'settings.nav.providers', icon: 'i-lucide-blocks', to: '/settings/providers' },
  { labelKey: 'settings.nav.plugins', icon: 'i-lucide-puzzle', to: '/settings/plugins' },
  { labelKey: 'settings.nav.about', icon: 'i-lucide-info', to: '/settings/about' },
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

// Every icon the app renders must be in the client bundle: the packaged build
// runs a strict Content-Security-Policy that blocks the runtime Iconify API
// fallback, so an unbundled icon would silently render as an empty box.
export function clientBundleIcons(): string[] {
  const names = [
    ...settingsNav.map(item => item.icon),
    ...THEME_OPTIONS.map(option => option.icon),
    ...aboutLinks.map(link => link.icon),
    aboutExternalLinkIcon,
    // Rendered by the language and quality settings pages for the selected row.
    'i-lucide-check',
    // Rendered by the quality page and the capsule's tier menu.
    'i-lucide-lock',
    'i-lucide-crown',
    'i-lucide-gauge',
    // Rendered by the providers page next to the plan's end date and renewal.
    'i-lucide-calendar-clock',
    'i-lucide-repeat',
    'i-lucide-refresh-cw',
    // Rendered by the notifications page's sample banner.
    'i-lucide-music',
    ...searchBundleIcons(),
    ...playerBundleIcons(),
    ...lyricsBundleIcons(),
    ...libraryBundleIcons(),
  ]
  return [...new Set(names.map(toIconifyName))]
}

function toIconifyName(name: string): string {
  const [prefix, ...rest] = name.replace(/^i-/, '').split('-')
  return `${prefix}:${rest.join('-')}`
}
