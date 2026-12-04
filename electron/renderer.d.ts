import type { NeteasePollResult } from './modules/providers/netease/contract.js'
import type { ThemePreference } from './modules/chrome/contract.js'
import type { MediaCommandEvent, MediaState } from './modules/media/contract.js'
import type { QQMusicAuthStatus, QQMusicHighlight, QQMusicPlayback, QQMusicPollResult, QQMusicQrImage, QQMusicQualityMenu, QualityRequest } from './modules/providers/qqmusic/contract.js'

import type { UpdaterBridge } from './modules/updater/contract.js'
import type { OnboardingBridge } from './modules/onboarding/contract.js'
import type { DesktopShell } from './modules/shell/contract.js'
import type { PluginProviderSource, PluginSettingsBridge, PluginStream, PluginSurfaceBridge } from '@quickplay/plugins'
import type { HighlightPoint, LyricSheet, Playback, QualityOffers } from '@quickplay/providers'
import type { LibraryPage, LibraryPageRequest, LibraryPlaylistDetail, LibraryProviderId, LibrarySettings, LibraryView } from '../shared/library.js'
import type { LyricClock, LyricFaceFile, LyricFacePick, LyricWindowState } from '../shared/lyrics.js'
import type { NotifySettings, NotifyStatus } from '../shared/notify.js'
import type { PlayPayload } from '../shared/player.js'
import type { CatalogLookup, SearchPage, SearchRequest } from '../shared/search.js'
import type { ShortcutId, ShortcutState, ShortcutWriteResult } from '../shared/shortcuts.js'

export interface QuickPlayDesktop {
  shell: DesktopShell
  onboarding?: OnboardingBridge
  updater?: UpdaterBridge
  plugins?: PluginSettingsBridge
  pluginSurfaces?: PluginSurfaceBridge
  pluginSources?: () => Promise<PluginProviderSource[]>
  resolvePluginStream?: (provider: string, songId: string) => Promise<PluginStream | null>
  platform: string
  // Main-process theme captured at preload. Live changes go through color mode.
  theme: ThemePreference
  versions: {
    electron: string
    chrome: string
    node: string
  }
  setWindowChrome: (preference: ThemePreference) => void
  onThemeChanged: (listener: (preference: ThemePreference) => void) => () => void
  media: {
    /** Publishes playback state to the main process (tray transport, and MPRIS on Linux). */
    sync: (state: MediaState) => void
    /** Controls coming back from the tray menu or the OS media panel. */
    onCommand: (listener: (event: MediaCommandEvent) => void) => () => void
  }
  providers: {
    netease: {
      play: (songId: string, quality: QualityRequest) => Promise<Playback | null>
      highlight: (songId: string) => Promise<HighlightPoint | null>
      qualities: (songId: string) => Promise<QualityOffers | null>
      cachedStatus: () => Promise<QQMusicAuthStatus | null>
      refreshStatus: () => Promise<QQMusicAuthStatus>
      start: () => Promise<QQMusicQrImage>
      poll: () => Promise<NeteasePollResult>
      cancel: () => Promise<void>
      revoke: () => Promise<void>
    }
    qqmusic: {
      /** The last answer from memory, no network call; null before the first. */
      cachedStatus: () => Promise<QQMusicAuthStatus | null>
      /** Forces a fresh lookup, for a timer tick or a manual refresh. */
      refreshStatus: () => Promise<QQMusicAuthStatus>
      start: () => Promise<QQMusicQrImage>
      poll: () => Promise<QQMusicPollResult>
      cancel: () => Promise<void>
      revoke: () => Promise<void>
      /** The platform's quality menu for one song, plans and locks included. */
      qualities: (songId: string) => Promise<QQMusicQualityMenu | null>
      /** The chorus start of one song; null when the platform declares none. */
      highlight: (songId: string) => Promise<QQMusicHighlight | null>
      /** Resolves a time-limited stream url plus the cover the OS panel needs. */
      play: (songId: string, quality?: QualityRequest) => Promise<QQMusicPlayback | null>
    }
  }
  lyric: {
    /**
     * The lyric sheet for one song, whichever provider it belongs to.
     *
     * Null means the lookup failed; a sheet with no lines means the track has no
     * words. The overlay reads the second as "nothing to sing" and keeps its
     * state, so the two must not be conflated.
     */
    sheet: (provider: string, songId: string) => Promise<LyricSheet | null>
  }
  shortcuts: {
    list: () => Promise<ShortcutState>
    set: (id: ShortcutId, accelerator: string | null) => Promise<ShortcutWriteResult>
    reset: (id?: ShortcutId) => Promise<ShortcutState>
    suspend: (paused: boolean) => Promise<void>
  }
  search: {
    query: (request: SearchRequest) => Promise<SearchPage>
    catalog: CatalogLookup
    dismiss: () => void
    resize: (height: number) => void
    setComposing: (active: boolean) => void
    onShown: (listener: () => void) => () => void
    onReset: (listener: () => void) => () => void
  }
  player: {
    /** Starts this song; the capsule stays hidden until it is asked for. */
    play: (payload: PlayPayload) => void
    /** Hides the capsule; playback keeps running. */
    hide: () => void
    /** Capsule only: this page is listening and wants the current song. */
    ready: () => void
    /** Capsule only: grow/shrink the window to fit the tier sheet. */
    resize: (height: number) => void
    /**
     * Capsule only: the queue moved on to this song by itself.
     *
     * Lets the host remember the track that is actually playing, so a reload of
     * the capsule resumes there instead of replaying the original pick.
     */
    follow: (payload: PlayPayload) => void
    /** Capsule only: the song to load. */
    onTrack: (listener: (payload: PlayPayload) => void) => () => void
    /** Capsule only: the pill appeared. */
    onShown: (listener: () => void) => () => void
    /** Capsule only: the pill is going away. */
    onHidden: (listener: () => void) => () => void
  }
  lyrics: {
    /** Shows the overlay, or hides it when it is already up. */
    toggle: () => void
    /** Hides the overlay. */
    hide: () => void
    /** Overlay only: this page is listening and wants the clock. */
    ready: () => void
    /** Asks for the current open, lock, type-size, and face state. */
    sync: () => void
    /** Lock lets clicks pass through the card, except its own unlock control. */
    lock: (locked: boolean) => void
    /** Overlay only: the lyric type, in CSS pixels. */
    setFont: (size: number) => void
    /** Sets the lyric face as a CSS font-family list; an empty string inherits the app face. */
    setFace: (family: string) => void
    /** Opens a native font picker and adopts the chosen file. */
    pickFace: () => Promise<LyricFacePick>
    /** Drops the stored font file; the family stack takes over again. */
    clearFace: () => void
    /** The stored font's bytes, for building a `FontFace`; null when none is stored. */
    loadFace: () => Promise<LyricFaceFile | null>
    /** A font file was installed or removed. */
    onFace: (listener: () => void) => () => void
    /** Capsule only: a playback sample for the overlay to interpolate. */
    clock: (clock: LyricClock) => void
    /** Overlay only: the card appeared. */
    onShown: (listener: () => void) => () => void
    /** Overlay only: the card is going away. */
    onHidden: (listener: () => void) => () => void
    /** Open, locked, and the current type size and face. */
    onState: (listener: (state: LyricWindowState) => void) => () => void
    /** Overlay only: the latest playback sample. */
    onClock: (listener: (clock: LyricClock) => void) => () => void
    /** Overlay only: the pointer entered or left the card. */
    onHover: (listener: (hot: boolean) => void) => () => void
  }
  library: {
    /** One page of a shelf; null when the request itself was malformed. */
    page: (request: LibraryPageRequest) => Promise<LibraryPage | null>
    /** One opened playlist, with its first page of songs. */
    playlist: (provider: string, id: string, page?: number) => Promise<LibraryPlaylistDetail | null>
    /** The saved edge, which the panel and the settings page both paint from. */
    settings: () => Promise<LibrarySettings>
    /** Moves the panel to the other edge; returns the stored answer. */
    setSide: (side: LibrarySettings['side']) => Promise<LibrarySettings>
    /** Switches which platform the shelves are read from; returns the stored answer. */
    setProvider: (provider: LibraryProviderId) => Promise<LibrarySettings>
    /** Records where the sheet was left off, so the next open resumes there. */
    setView: (view: LibraryView) => Promise<LibraryView>
    /** Shows the panel, or hides it when it is already up. */
    toggle: () => void
    /** Hides the panel. */
    hide: () => void
    /** Panel only: this page is listening and wants the current state. */
    ready: () => void
    /** Panel only: the sheet appeared. */
    onShown: (listener: () => void) => () => void
    /** Panel only: the sheet is going away. */
    onHidden: (listener: () => void) => () => void
    /** The saved edge changed (from settings or the panel's own handle). */
    onState: (listener: (settings: LibrarySettings) => void) => () => void
  }
  notify: {
    /** The saved switch. */
    settings: () => Promise<NotifySettings>
    /**
     * Whether announcing is possible at all: the host's own answer, plus whether
     * the OS refused a banner this session.
     */
    status: () => Promise<NotifyStatus>
    /** Saves the switch; returns the stored answer. */
    setEnabled: (enabled: boolean) => Promise<NotifySettings>
    /** The switch or the OS's verdict changed. */
    onState: (listener: (state: { settings: NotifySettings, status: NotifyStatus }) => void) => () => void
  }
}

declare global {
  interface Window {
    quickplay: QuickPlayDesktop
  }
}

export {}
