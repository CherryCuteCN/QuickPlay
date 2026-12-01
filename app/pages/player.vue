<script setup lang="ts">
import gsap from 'gsap'
import { VOLUME_STEP } from '@quickplay/player'
import { type AudioQuality, type QualityOffer, type QualityRequest } from '@quickplay/providers'
import type { PlayPayload } from '#shared/player'
import { motionReduced } from '~/utils/motion'
import { isActionableShortfall, lockedReasonKey, offersPlan, shortfallNoteKey, sortTiers, tierDetail } from '~/utils/quality'
import { loadHighlight, playTrackPayload, usePlayer, type HighlightPoint } from '~/composables/usePlayer'

definePageMeta({ layout: 'player' })

const { t } = useI18n()

const {
  state,
  resume,
  toggle,
  next,
  previous,
  seek,
  tiers,
  accountMembership,
  refreshTiers,
  request,
  setQuality,
  volume: level,
  volumeTier,
  setVolume,
  toggleMuted,
  nudgeVolume,
  repeat,
  cycleRepeat,
} = usePlayer()

const payload = shallowRef<PlayPayload | null>(null)
const failure = ref(false)
const busy = ref(false)
/** Whether the lyrics card is on screen, so this button can read as a switch. */
const lyricsOpen = ref(false)
/** A locked card cannot be clicked, so this button is what unlocks it. */
const lyricsLocked = ref(false)

/** The current track's hook point, null while unknown or when the platform has none. */
const highlight = shallowRef<HighlightPoint | null>(null)
/** Guards against a slow answer for the previous song landing on the new one. */
let highlightTicket = 0

/**
 * Asks the provider where this track's chorus starts.
 *
 * Deliberately fire-and-forget relative to playback: the hook is a nicety on the
 * seek bar, and a track must start even if this never answers. A failed lookup
 * leaves no marker rather than an error, and a late answer for a song that is no
 * longer playing is dropped — the bar has a single marker and it must belong to
 * the track under it.
 */
async function refreshHighlight(next: PlayPayload): Promise<void> {
  const ticket = ++highlightTicket
  const found = await loadHighlight(next.provider, next.id).catch(() => null)
  if (ticket !== highlightTicket || payload.value?.id !== next.id)
    return
  highlight.value = found
}

const pill = ref<HTMLElement | null>(null)
const rail = ref<HTMLElement | null>(null)

/** While the pointer is on the rail the bar previews the target, not the playhead. */
const scrubbing = ref(false)
const scrubRatio = ref(0)
/** Pointer over the rail without a drag: the bar reports what is under it. */
const hovering = ref(false)
const hoverRatio = ref(0)

/**
 * Where this track's chorus starts, as a fraction of its duration.
 *
 * A provider reports the hook as an absolute position in seconds — that is the
 * one thing every platform can agree on — while a seek bar works in ratios. The
 * conversion happens here, once, so the template never divides by a duration
 * that might still be 0 while the stream is loading.
 */
const hookRatio = computed(() => {
  if (!highlight.value || duration.value <= 0)
    return null
  return Math.min(Math.max(highlight.value.at / duration.value, 0), 1)
})

const coverFailed = ref(false)

const title = computed(() => payload.value?.name || t('player.empty'))
const artist = computed(() => payload.value?.artist ?? '')
const provider = computed(() => payload.value?.provider ?? 'qqmusic')
const hasTrack = computed(() => payload.value !== null)

const duration = computed(() => {
  const live = state.value.duration
  if (live > 0)
    return live
  return payload.value?.duration ?? 0
})

const position = computed(() => Math.min(state.value.position, duration.value || state.value.position))

const ratio = computed(() => {
  if (scrubbing.value)
    return scrubRatio.value
  if (duration.value <= 0)
    return 0
  return Math.min(Math.max(position.value / duration.value, 0), 1)
})

const playing = computed(() => state.value.status === 'playing' || state.value.status === 'loading')

const outcome = computed(() => state.value.quality)

/**
 * The badge beside the clock.
 *
 * A stream is described by what *arrived*, not by what was asked for. The badge
 * only turns amber when the account was the reason: a song that simply has no
 * tape master is the normal case across most of a catalogue, and flagging it
 * would teach the listener to ignore the one warning they can act on.
 *
 * The capsule names the canonical rung ("Lossless"), not the platform's own tier
 * string ("SQ 无损 FLAC"): that string belongs in the sheet, where there is room
 * to list every tier beside its bitrate and plan. On the pill the chip sits
 * beside the source tag, so it stays as short as the level allows.
 */
const qualityBadge = computed(() => {
  const live = outcome.value
  if (!live)
    return null
  return {
    label: t(`player.quality.levels.${live.delivered}`),
    // Only a plan shortfall is worth a warning; the tier sheet states the other
    // two plainly, because the catalogue decided them, not the listener.
    degraded: isActionableShortfall(live.shortfall),
  }
})

const statusText = computed(() => {
  if (failure.value)
    return t('player.failed')
  if (!hasTrack.value)
    return t('player.hint')
  if (busy.value || state.value.status === 'loading')
    return t('player.loading')
  if (state.value.status === 'error')
    return t('player.failed')
  return artist.value || t('player.unknownArtist')
})

const elapsed = computed(() => formatTime(scrubbing.value ? scrubRatio.value * duration.value : position.value))
const total = computed(() => (duration.value > 0 ? formatTime(duration.value) : ''))

/**
 * Whether the time bubble is showing.
 *
 * It reports the target the pointer is over, not the playhead: a listener
 * deciding where to jump needs the time under the cursor before committing to
 * a click, and a bar that only answers while held is a guess until it is too
 * late to back out.
 */
const previewing = computed(() => hasTrack.value && duration.value > 0 && (scrubbing.value || hovering.value))

/** The ratio the bubble and its own position report; the playhead stays put. */
const previewRatio = computed(() => (scrubbing.value ? scrubRatio.value : hoverRatio.value))

const previewTime = computed(() => formatTime(previewRatio.value * duration.value))

/**
 * Whether the pointer is close enough to the chorus mark that the bubble can
 * name it.
 *
 * The window is a fraction of the bar rather than a time: the mark is 2px wide,
 * and requiring a pixel-exact hover would make it undiscoverable. Two percent of
 * the rail is roughly a thumb's width on the pill.
 */
const nearHook = computed(() => {
  if (hookRatio.value === null)
    return false
  return Math.abs(previewRatio.value - hookRatio.value) <= 0.02
})

const cover = computed(() => {
  if (coverFailed.value)
    return undefined
  return payload.value?.artwork ?? undefined
})

/** Source label for the provider the song came from; empty when there is none. */
const providerLabel = computed(() => {
  if (!hasTrack.value)
    return ''
  return provider.value === 'qqmusic' ? t('search.providers.qqmusic') : provider.value
})

/* ---- panels ------------------------------------------------------------- */

/**
 * Which panel is expanded under the row, if any.
 *
 * One slot for both panels on purpose: the window only grows by the height of
 * whatever is open, and allowing two at once would either clip the second or
 * demand a taller cap for a menu nobody looks at together. Opening one closes
 * the other.
 */
const panel = ref<'quality' | 'volume' | null>(null)
/** Every tier this track has, best first, each with its plan and lock state. */
const sheetTiers = computed(() => sortTiers(tiers.value))

/**
 * The request in force for the current track, mirrored into a ref.
 *
 * Deliberately *not* the shared preference: a level picked from the tier sheet
 * belongs to that song, so reading `quality.get()` here would paint a global
 * choice over a per-track decision and claim the next song was capped for it.
 */
const selectedRequest = computed<QualityRequest>(() => request.value)

/**
 * The label the button carries.
 *
 * What arrived wins once anything has resolved. Before that, `auto` reads as
 * "follow the platform" rather than as an arbitrary rung — naming a level the
 * listener never picked would be a claim about the stream we do not have yet.
 */
const currentLabel = computed(() => {
  if (qualityBadge.value)
    return qualityBadge.value.label
  if (selectedRequest.value === 'auto')
    return t('player.quality.auto')
  return t(`player.quality.levels.${selectedRequest.value}`)
})

/** True when the sheet is following the platform rather than a fixed rung. */
const followingPlatform = computed(() => selectedRequest.value === 'auto')

/** The note under the tier list, or null when the stream arrived as asked. */
const shortfallText = computed(() => {
  const live = outcome.value
  const key = shortfallNoteKey(live?.shortfall)
  if (!key || !live)
    return null
  return t(key, {
    requested: t(`player.quality.levels.${live.target}`),
    delivered: t(`player.quality.levels.${live.delivered}`),
  })
})

/** Percentage for the slider and the level readout beside it. */
const volumePercent = computed(() => Math.round(level.value.volume * 100))

/** Icon for the current level; mute swaps in the crossed speaker. */
const VOLUME_ICONS = {
  muted: 'i-lucide-volume-x',
  low: 'i-lucide-volume-1',
  medium: 'i-lucide-volume-2',
  high: 'i-lucide-volume-2',
} as const
const volumeIcon = computed(() => VOLUME_ICONS[volumeTier.value])

/**
 * Glyph per repeat mode.
 *
 * The three modes are one cycle, and the glyph is the whole state readout: a
 * bare repeat arrow means "loop the queue", the same arrow with a `1` means
 * "loop this song", and the struck-through arrow means "stop at the end". The
 * cycle order (order → all → one) is what makes that readable without a menu.
 */
const REPEAT_ICONS = {
  off: 'i-lucide-repeat-off',
  all: 'i-lucide-repeat',
  one: 'i-lucide-repeat-1',
} as const
const repeatIcon = computed(() => REPEAT_ICONS[repeat.value])
/** Spoken label, so the button announces the mode it is in and the next one. */
const repeatLabel = computed(() => t(`player.repeat.modes.${repeat.value}`))
/** Whether the control should sit forward: any looping mode is an active choice. */
const repeatActive = computed(() => repeat.value !== 'off')

/** The collapsed pill height; must match `CAPSULE_HEIGHT` in the host. */
const PILL_HEIGHT = 84
/** How long the pill takes to grow into a panel, and to shrink back out of one.
 *  Opening is slower than closing: an opening drawer should be watchable, a
 *  closing one should just get out of the way. The CSS `qp-sheet` leave duration
 *  is matched to the closing number so the panel never outlives its window. */
const SHEET_OPEN_MS = 0.26
const SHEET_CLOSE_MS = 0.18

/** Whether the pill is taller than its collapsed height — a drawer is opening,
 *  open, or still closing. Drives the seek bar, which belongs to the collapsed
 *  pill and must not sit over a panel: it stays hidden until the window has
 *  finished shrinking, so it never floats across a closing sheet. */
const drawerOpen = ref(false)

/** The resize tween in flight, if any. One at a time: growth and collapse share
 *  the same channel, and a second tween must cut the first rather than fight it. */
let heightTween: gsap.core.Tween | undefined
/** The last height handed to the host, so a tween never re-sends a frame. */
let sentHeight = PILL_HEIGHT
/** The panel currently on screen, kept so a late tier list can re-measure it. */
let sheetNode: HTMLElement | null = null

function reportHeight(value: number): void {
  const bridge = window.quickplay?.player
  if (!bridge)
    return
  const rounded = Math.max(PILL_HEIGHT, Math.round(value))
  if (rounded === sentHeight)
    return
  sentHeight = rounded
  bridge.resize(rounded)
}

/**
 * Tweens the window to `target`.
 *
 * The pill *is* the window, so opening a panel is a window resize and not a CSS
 * transform: anything drawn past 100% height is clipped by the host, and a
 * transform would only move the clipped shape around. Driving the resize frame
 * by frame makes the pill open like a drawer instead of snapping to a new size.
 *
 * The start height is read back from the viewport rather than remembered, because
 * the host clamps what the page asks for (a sheet taller than its cap) and the
 * window would otherwise be asked to tween from a height it never had. That also
 * makes a re-measure of an unchanged panel a no-op, since the target and the
 * current height match.
 */
function tweenHeight(target: number): void {
  heightTween?.kill()
  heightTween = undefined
  const collapsed = target <= PILL_HEIGHT
  // Opening claims the collapsed chrome (the seek bar) away at once; collapsing
  // hands it back only once the window has finished shrinking, so the bar never
  // rides down the inside of a closing drawer.
  if (!collapsed)
    drawerOpen.value = true
  const from = window.innerHeight || sentHeight
  const bridge = window.quickplay?.player
  if (!bridge || motionReduced() || Math.abs(target - from) < 1) {
    sentHeight = Math.round(from)
    reportHeight(target)
    drawerOpen.value = !collapsed
    return
  }
  sentHeight = Math.round(from)
  const state = { height: from }
  heightTween = gsap.to(state, {
    height: target,
    duration: target > from ? SHEET_OPEN_MS : SHEET_CLOSE_MS,
    // Opening decelerates into place; closing accelerates out of it — the two
    // halves of one movement, so toggling back and forth has no seam.
    ease: target > from ? 'power2.out' : 'power2.inOut',
    onUpdate: () => reportHeight(state.height),
    onComplete: () => {
      heightTween = undefined
      // The host may have clamped the last frame, so the window's real height is
      // the truth from here on — not whatever was asked for.
      sentHeight = Math.round(window.innerHeight || target)
      drawerOpen.value = !collapsed
    },
  })
}

/**
 * The range's value, 0..100.
 *
 * A computed rather than a plain ref so the slider always reads the shared
 * level: dragging writes back through `setVolume`, while a change from another
 * window or the OS panel flows in the other direction.
 */
const volumeInput = computed({
  get: () => volumePercent.value,
  set(value: number) {
    if (!Number.isFinite(value))
      return
    setVolume(value / 100)
  },
})

function togglePanel(next: 'quality' | 'volume'): void {
  if (!hasTrack.value)
    return
  // Opening a drawer takes the seek bar away, so the preview it was showing
  // has to go with it rather than linger over the sheet.
  hovering.value = false
  if (panel.value === next) {
    panel.value = null
    return
  }
  panel.value = next
  // The tier menu is per song, so the first open for a track still has to fetch
  // it; volume needs nothing.
  if (next === 'quality' && sheetTiers.value.length === 0 && payload.value)
    void refreshTiers(payload.value.id)
}

function closeSheet(): void {
  panel.value = null
}

/**
 * The height the window must have to show `el` (an open panel) in full.
 *
 * The pill *is* the window, so the panel is a flex child squeezed into whatever
 * room the collapsed capsule left — its laid-out height says nothing about how
 * tall it wants to be, and only `scrollHeight` still knows. `offsetTop` is the
 * row above it (the pill is the offset parent, since it is positioned), which
 * keeps this correct if the cover row is ever restyled.
 */
function sheetHeight(el: HTMLElement): number {
  // The pill's own 1px border, top and bottom: `offsetTop` starts inside it and
  // the window's height includes it.
  const pillBorders = 2
  // A panel's border is outside `scrollHeight` too (only its padding is inside).
  const sheetBorders = el.offsetHeight - el.clientHeight
  // The tier list is its own scroll box, so once the window is clamped the
  // sheet's scrollHeight stops at the visible rows. The hidden ones still have
  // to be asked for, or the lower rungs stay clipped and cannot be selected.
  const list = el.querySelector<HTMLElement>('.qp-capsule-tiers')
  const listOverflow = list ? Math.max(0, list.scrollHeight - list.clientHeight) : 0
  return pillBorders + el.offsetTop + el.scrollHeight + listOverflow + sheetBorders
}

/**
 * Grows the window to whatever the panel just rendered.
 *
 * The element comes from the transition hook rather than a template ref: while a
 * panel swaps for the other one both are briefly in the DOM, and a shared ref
 * would be cleared by the leaving copy. Holding the node here means the tier
 * list arriving late can re-measure the panel that is actually on screen.
 */
function onSheetEnter(el: Element): void {
  sheetNode = el as HTMLElement
  tweenHeight(sheetHeight(sheetNode))
}

/**
 * Collapses the window alongside the panel's own exit.
 *
 * Skipped when another panel is already queued: a switch from the tier list to
 * the level slider keeps its height through the swap and only retargets at the
 * end, instead of snapping shut and open again in between.
 */
function onSheetLeave(): void {
  if (panel.value !== null || leaving)
    return
  sheetNode = null
  // The panel shrinks away while the window shrinks under it, so the pill's
  // bottom edge stays put and the drawer reads as one movement.
  tweenHeight(PILL_HEIGHT)
}

watch(sheetTiers, () => {
  // The rows only exist once the platform answers, so the drawer has to grow a
  // second time when the list lands under an already-open shell.
  if (!import.meta.client || panel.value !== 'quality' || !sheetNode)
    return
  tweenHeight(sheetHeight(sheetNode))
})

/**
 * Applies a tier to the track that is playing.
 *
 * This is a statement about *this* song, so it goes through the engine's
 * track-scoped override rather than the shared preference — picking "SQ 无损"
 * here used to lock every later track to a master most of them do not have.
 */
async function pick(entry: QualityOffer): Promise<void> {
  if (!entry.reachable)
    return
  panel.value = null
  await setQuality(entry.quality)
}

/** Hands the current track back to the platform's own ceiling. */
async function followPlatform(): Promise<void> {
  panel.value = null
  await setQuality('auto')
}

/** Label for a locked row: why it is locked, or nothing when it is playable. */
function lockText(entry: Parameters<typeof lockedReasonKey>[0]): string | null {
  const key = lockedReasonKey(entry, accountMembership.value)
  return key ? t(key) : null
}

function planText(entry: QualityOffer): string | null {
  // Only advertise a plan the platform could actually honour: a tier this song
  // does not have is not unlocked by subscribing.
  return offersPlan(entry) ? t(`player.quality.plans.${entry.membership}`) : null
}

/**
 * Whether a row is the stream that is playing right now.
 *
 * Compares the platform tier id, not the shared rung: QQ ships several masters
 * on one rung (SQ and Hi-Res both read as lossless-ish), and matching by rung
 * would light up two rows at once.
 */
function isCurrent(entry: Parameters<typeof sortTiers>[0][number]): boolean {
  const delivered = outcome.value?.deliveredTierId
  if (delivered)
    return entry.id === delivered
  return entry.quality === outcome.value?.delivered
}

/* ---- playback ----------------------------------------------------------- */

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0)
    return '0:00'
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function togglePlayback(): void {
  if (!hasTrack.value || failure.value)
    return
  // A finished track resumes as a replay rather than a no-op pause of silence.
  if (state.value.status === 'ended') {
    seek(0)
    void resume()
    return
  }
  void toggle()
}

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    if (panel.value !== null) {
      closeSheet()
      return
    }
    window.quickplay?.player.hide()
    return
  }
  if (event.key === ' ' && event.target === document.body) {
    event.preventDefault()
    togglePlayback()
  }
  // Up/Down trim the level the way they do in any media app. Scoped to the
  // document body so they never fight a focused slider: the seek bar and the
  // volume slider both own the arrow keys while they have focus.
  if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && event.target === document.body) {
    if (!hasTrack.value)
      return
    event.preventDefault()
    nudgeVolume(event.key === 'ArrowUp' ? VOLUME_STEP : -VOLUME_STEP)
  }
}

/** Maps a pointer position on the rail to 0..1, clamped to the track. */
function ratioAt(clientX: number): number {
  const el = rail.value
  if (!el)
    return 0
  const box = el.getBoundingClientRect()
  if (box.width <= 0)
    return 0
  return Math.min(Math.max((clientX - box.left) / box.width, 0), 1)
}

function beginScrub(event: PointerEvent): void {
  if (!hasTrack.value || duration.value <= 0)
    return
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  scrubbing.value = true
  scrubRatio.value = ratioAt(event.clientX)
}

function moveScrub(event: PointerEvent): void {
  if (!hasTrack.value || duration.value <= 0)
    return
  // The idle pointer previews its own target too, so the bubble follows the
  // cursor across the bar whether or not a button is down.
  hoverRatio.value = ratioAt(event.clientX)
  if (!scrubbing.value)
    return
  scrubRatio.value = hoverRatio.value
}

/** Touch has no hover: the bubble belongs to the drag only, and leaves with it. */
function enterScrub(event: PointerEvent): void {
  if (event.pointerType === 'touch')
    return
  hoverRatio.value = ratioAt(event.clientX)
  hovering.value = hasTrack.value && duration.value > 0
}

function leaveScrub(): void {
  hovering.value = false
}

/** Whether a client position is still over the rail, used when a drag ends. */
function overRail(clientX: number): boolean {
  const el = rail.value
  if (!el)
    return false
  const box = el.getBoundingClientRect()
  return clientX >= box.left && clientX <= box.right
}

function endScrub(event: PointerEvent): void {
  if (!scrubbing.value)
    return
  const target = ratioAt(event.clientX) * duration.value
  scrubbing.value = false
  // A drag can end anywhere on screen. Pointer capture suppresses the boundary
  // events for its duration, so hover is re-derived here: released past the
  // bar's end the bubble has nothing left to point at. Touch has no hover to
  // come back to, so lifting the finger dismisses it for good.
  hovering.value = event.pointerType !== 'touch'
    && hasTrack.value
    && duration.value > 0
    && overRail(event.clientX)
  seek(Math.max(target, 0))
}

function nudge(delta: number): void {
  if (duration.value <= 0)
    return
  seek(Math.min(Math.max(position.value + delta, 0), duration.value))
}

function hide(): void {
  window.quickplay?.player.hide()
}

const lyricsLabel = computed(() => {
  if (lyricsOpen.value && lyricsLocked.value)
    return t('player.lyrics.unlock')
  if (lyricsOpen.value)
    return t('player.lyrics.close')
  return t('player.lyrics.open')
})

/**
 * Opens the lyrics card, closes it, or unlocks it.
 *
 * Unlock is the odd one out and it has to live here: once the card is locked
 * its own buttons no longer receive clicks, so the capsule is the only control
 * that can give them back. A second press, now that it is unlocked, closes it.
 */
function onLyrics(): void {
  const lyrics = window.quickplay?.lyrics
  if (!lyrics)
    return
  if (lyricsOpen.value && lyricsLocked.value) {
    lyrics.lock(false)
    return
  }
  lyrics.toggle()
}

/** Hands the overlay a sample it can interpolate. The audio element stays here. */
function publishClock(): void {
  if (!import.meta.client)
    return
  const track = payload.value
  if (!track)
    return
  window.quickplay?.lyrics.clock({
    provider: track.provider,
    id: track.id,
    name: track.name,
    position: state.value.position,
    duration: state.value.duration > 0 ? state.value.duration : Math.max(track.duration ?? 0, 0),
    playing: state.value.status === 'playing',
    at: Date.now(),
  })
}

watch(
  () => [payload.value?.id, payload.value?.name, state.value.status, state.value.position, state.value.duration] as const,
  () => publishClock(),
)

function entrance(): void {
  // A fresh entrance (including the replay after a page reload) can no longer be
  // mid-departure.
  leaving = false
  const el = pill.value
  if (!el)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 1, scale: 1 })
    return
  }
  gsap.killTweensOf(el)
  // The pill grows out of the Dock edge. It only scales (origin at the bottom),
  // never translates: the window is exactly the capsule, so anything pushed past
  // its bounds would be clipped mid-tween.
  gsap.fromTo(el, {
    autoAlpha: 0,
    scale: 0.9,
  }, {
    autoAlpha: 1,
    scale: 1,
    duration: 0.34,
    ease: 'power3.out',
    force3D: false,
    clearProps: 'transform',
  })
}

/** Set while the pill is on its way out, so closing it does not also play the
 *  drawer's collapse under a fading capsule. */
let leaving = false

function departure(): void {
  // A hidden window stops painting, so any open panel has to be gone before the
  // exit plays; otherwise the next open would start as a tall window with no
  // content. The height snaps back rather than tweening: the pill is already
  // fading out, and a resize under a fading glyph reads as a shudder.
  leaving = true
  heightTween?.kill()
  heightTween = undefined
  sheetNode = null
  drawerOpen.value = false
  // A hidden window stops receiving pointer events, so the hover it was
  // tracking would otherwise be frozen and reappear under a fresh pill.
  hovering.value = false
  sentHeight = Math.round(window.innerHeight || PILL_HEIGHT)
  reportHeight(PILL_HEIGHT)
  panel.value = null
  const el = pill.value
  if (!el)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 0 })
    return
  }
  gsap.killTweensOf(el)
  gsap.to(el, { autoAlpha: 0, scale: 0.94, duration: 0.16, ease: 'power2.in', force3D: false })
}

async function load(next: PlayPayload): Promise<void> {
  const same = payload.value !== null
    && payload.value.id === next.id
    && payload.value.provider === next.provider

  // `PLAYER_TRACK` also arrives after a page reload, so an already-live song
  // must not restart from the top of its stream. Picking it again in search is
  // a resume — the listener asked for that song, not for its first second. The
  // hook point still has to be fetched: a reloaded page has no marker yet.
  if (same && (state.value.status === 'playing' || state.value.status === 'loading')) {
    if (!highlight.value)
      void refreshHighlight(next)
    return
  }
  if (same && state.value.status === 'paused') {
    await resume()
    return
  }

  payload.value = next
  coverFailed.value = false
  failure.value = false
  busy.value = true
  panel.value = null
  // The previous song's hook must not be drawn over the new one's bar while the
  // platform is still answering; a stale marker is worse than none.
  highlight.value = null
  try {
    const ok = await playTrackPayload(next)
    failure.value = !ok
    // Ask the platform what this track can stream at, so the picker can show
    // every tier (locks and plans included) before anything is switched. The
    // hook point rides along: it needs a lyric/detail round trip of its own, so
    // it must never hold up playback.
    if (ok) {
      await Promise.all([
        refreshTiers(next.id),
        refreshHighlight(next),
      ])
    }
  }
  catch {
    failure.value = true
  }
  finally {
    busy.value = false
  }
}

const bridge = import.meta.client ? window.quickplay?.player : undefined
const lyricsBridge = import.meta.client ? window.quickplay?.lyrics : undefined

const offLyricsState = lyricsBridge?.onState((incoming) => {
  lyricsOpen.value = incoming.open
  lyricsLocked.value = incoming.locked
})

// Handlers are registered before this point, so announcing readiness here means
// nothing sent in reply can be dropped. Without it a shortcut pressed while the
// page was hydrating would show an empty pill.
const offTrack = bridge?.onTrack((incoming) => {
  void load(incoming)
})

const offShown = bridge?.onShown(() => {
  entrance()
})

const offHidden = bridge?.onHidden(() => {
  departure()
})

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  const el = pill.value
  // Hide before the first paint so the window never flashes the pill at full
  // opacity for a frame; the entrance runs when the main process says it is up.
  // Reduced motion skips it, or a missed cue would leave the capsule invisible.
  if (el)
    gsap.set(el, motionReduced() ? { autoAlpha: 1 } : { autoAlpha: 0, scale: 0.9 })
  // Handlers exist from here on, so announcing readiness cannot lose a reply.
  bridge?.ready()
  // The overlay may already be up from its own shortcut. Ask for that state,
  // and push a clock so a paused song is not a blank card.
  lyricsBridge?.sync()
  publishClock()
})

onScopeDispose(() => {
  offTrack?.()
  offShown?.()
  offHidden?.()
  offLyricsState?.()
  window.removeEventListener('keydown', onKey, true)
  heightTween?.kill()
  if (pill.value)
    gsap.killTweensOf(pill.value)
})
</script>

<template>
  <div class="qp-player-stage">
    <div
      ref="pill"
      class="qp-capsule"
      :class="[playing ? 'is-playing' : '', hasTrack ? 'has-track' : 'is-empty', drawerOpen ? 'is-sheeting' : '']"
    >
      <div class="qp-capsule-tint" aria-hidden="true">
        <!-- Cross-faded, not swapped: the halo is the track's colour, so a hard
             cut between two covers flashes the whole pill. -->
        <Transition name="qp-tint">
          <img v-if="cover" :key="cover" :src="cover" alt="" draggable="false" decoding="async">
        </Transition>
      </div>

      <div class="qp-capsule-row">
        <span class="qp-capsule-cover">
          <!-- The leaving cover stays in the flow (absolutely stacked), so one
               artwork dissolves into the next instead of blinking. -->
          <Transition name="qp-cover">
            <img
              v-if="cover"
              :key="cover"
              :src="cover"
              alt=""
              draggable="false"
              decoding="async"
              @error="coverFailed = true"
            >
          </Transition>
          <UIcon v-if="!cover" name="i-lucide-music" class="qp-capsule-cover-icon" aria-hidden="true" />
        </span>

        <span class="qp-capsule-copy">
          <span class="qp-capsule-headline">
            <span class="qp-capsule-title">{{ title }}</span>
            <!-- Source and level are one cluster, hugging the title. Pushing
                 either of them toward the transport made a short title look
                 stranded and turned the level chip into a stray button. -->
            <span v-if="hasTrack" class="qp-capsule-tags">
              <span v-if="providerLabel" class="qp-capsule-badge">
                <span class="qp-capsule-mark" aria-hidden="true">
                  <QQIcon v-if="provider === 'qqmusic'" />
                </span>
                <span>{{ providerLabel }}</span>
              </span>
              <button
                type="button"
                class="qp-capsule-quality"
                :class="qualityBadge?.degraded ? 'is-degraded' : ''"
                :aria-label="t('player.quality.open')"
                :aria-expanded="panel === 'quality'"
                @click="togglePanel('quality')"
              >
                {{ currentLabel }}
              </button>
            </span>
          </span>
          <span class="qp-capsule-meta">
            <span class="qp-capsule-artist">{{ statusText }}</span>
            <!-- The clock belongs with the track text: the seek bar stays a bare
                 line so it can hug the bottom edge without a row of its own. -->
            <template v-if="hasTrack && total">
              <span class="qp-capsule-sep" aria-hidden="true">·</span>
              <span class="qp-capsule-clock">{{ elapsed }} / {{ total }}</span>
            </template>
          </span>
        </span>

        <span class="qp-capsule-controls">
          <button
            type="button"
            class="qp-capsule-button"
            :aria-label="t('player.previous')"
            :disabled="!hasTrack"
            @click="previous()"
          >
            <UIcon name="i-lucide-skip-back" class="qp-capsule-icon" />
          </button>
          <button
            type="button"
            class="qp-capsule-button is-primary"
            :aria-label="playing ? t('player.pause') : t('player.play')"
            :disabled="!hasTrack || failure"
            @click="togglePlayback"
          >
            <!-- Both glyphs are stacked and cross-faded rather than swapped: a
                 one-frame icon change is the most-read transition on the pill,
                 and it should read as a press, not a flicker. -->
            <span class="qp-capsule-glyph" aria-hidden="true">
              <Transition name="qp-glyph">
                <UIcon
                  v-if="playing"
                  key="pause"
                  name="i-lucide-pause"
                  class="qp-capsule-icon"
                />
                <UIcon
                  v-else
                  key="play"
                  name="i-lucide-play"
                  class="qp-capsule-icon is-play"
                />
              </Transition>
            </span>
          </button>
          <button
            type="button"
            class="qp-capsule-button"
            :aria-label="t('player.next')"
            :disabled="!hasTrack"
            @click="next()"
          >
            <UIcon name="i-lucide-skip-forward" class="qp-capsule-icon" />
          </button>
          <!-- One button walks order → queue loop → single loop. The glyph is
               the state, so there is no menu to open: the mode the listener
               ends up in is visible at a glance beside the transport. Rendered
               only once a track exists, for the same reason as the volume
               button below: the glyph comes from the saved mode, which the
               prerendered HTML cannot know, so painting it earlier would
               mismatch on hydration. -->
          <button
            v-if="hasTrack"
            type="button"
            class="qp-capsule-button is-repeat"
            :class="repeatActive ? 'is-active' : ''"
            :aria-label="repeatLabel"
            :aria-pressed="repeatActive"
            :title="repeatLabel"
            @click="cycleRepeat()"
          >
            <UIcon :name="repeatIcon" class="qp-capsule-icon" />
          </button>
          <!-- Only once a track exists: the icon is derived from the saved level,
               which the prerendered HTML cannot know — rendering it before
               hydration would mismatch. An empty pill has nothing to trim
               anyway. -->
          <button
            v-if="hasTrack"
            type="button"
            class="qp-capsule-button"
            :aria-label="t('player.volume.open')"
            :aria-expanded="panel === 'volume'"
            @click="togglePanel('volume')"
          >
            <UIcon :name="volumeIcon" class="qp-capsule-icon" />
          </button>
          <button
            type="button"
            class="qp-capsule-button is-lyrics"
            :class="lyricsOpen ? 'is-active' : ''"
            :aria-label="lyricsLabel"
            :aria-pressed="lyricsOpen"
            :title="lyricsLabel"
            @click="onLyrics"
          >
            <UIcon
              :name="lyricsOpen && lyricsLocked ? 'i-lucide-lock' : 'i-lucide-captions'"
              class="qp-capsule-icon"
            />
          </button>
          <button
            type="button"
            class="qp-capsule-button is-quiet"
            :aria-label="t('player.close')"
            @click="hide"
          >
            <UIcon name="i-lucide-x" class="qp-capsule-icon" />
          </button>
        </span>
      </div>

      <div
        ref="rail"
        class="qp-capsule-seek"
        :class="scrubbing ? 'is-scrubbing' : ''"
        role="slider"
        :aria-label="t('player.progress')"
        :aria-valuemin="0"
        :aria-valuemax="Math.round(duration)"
        :aria-valuenow="Math.round(scrubbing ? scrubRatio * duration : position)"
        :aria-valuetext="`${elapsed} / ${total || '0:00'}`"
        :aria-disabled="hasTrack ? undefined : 'true'"
        :tabindex="hasTrack ? 0 : -1"
        @pointerdown="beginScrub"
        @pointerenter="enterScrub"
        @pointermove="moveScrub"
        @pointerleave="leaveScrub"
        @pointerup="endScrub"
        @pointercancel="endScrub"
        @keydown.left.prevent="nudge(-5)"
        @keydown.right.prevent="nudge(5)"
      >
        <span class="qp-capsule-track" aria-hidden="true">
          <span class="qp-capsule-fill" :style="{ transform: `scaleX(${ratio})` }" />
        </span>
        <!-- The chorus start: one dot on the bar, which is the whole feature.
             A circle rather than a line — a line on a 3px track reads as a seam
             in the bar, a dot reads as a landmark to aim at. It has no hit area
             of its own: clicking it seeks like any other point on the rail. -->
        <span
          v-if="hookRatio !== null"
          class="qp-capsule-hook"
          :style="{ left: `${hookRatio * 100}%` }"
          aria-hidden="true"
        />
        <!-- A quiet ghost of the target under the pointer, so the bar answers
             before the click. It never moves the playhead: the fill and the
             thumb keep showing what is actually playing. -->
        <span
          class="qp-capsule-hover"
          :style="{ left: `${previewRatio * 100}%`, opacity: previewing && !scrubbing ? 1 : 0 }"
          aria-hidden="true"
        />
        <span class="qp-capsule-thumb" :style="{ left: `${ratio * 100}%` }" aria-hidden="true" />
        <!-- The time bubble rides the pointer, so it fades in place instead of
             appearing above the bar out of nowhere. It reads the target, not the
             playhead: deciding where to jump needs the time under the cursor. -->
        <Transition name="qp-bubble">
          <!-- Clamped to the rail's own ends: a bubble half outside the capsule
               would be clipped by the window, so near either edge it stops and
               reads fully instead of hanging off the bar. Hovering the chorus
               mark trades the bare time for the time *and* its name, so the
               mark explains itself on the one surface that has room. -->
          <span
            v-if="previewing"
            class="qp-capsule-bubble"
            :class="nearHook ? 'is-hook' : ''"
            :style="{ left: `clamp(24px, ${previewRatio * 100}%, calc(100% - 24px))` }"
            aria-hidden="true"
          >
            <template v-if="nearHook">
              <span class="qp-capsule-bubble-label">{{ t('player.highlight') }}</span>
              <span class="qp-capsule-bubble-time">{{ previewTime }}</span>
            </template>
            <template v-else>
              {{ previewTime }}
            </template>
          </span>
        </Transition>
      </div>

      <!-- One drawer, two faces. The tier menu and the level slider never coexist:
           a single window slot means the pill grows by exactly the open panel's
           height. Swapping them cross-fades in place (the leaving face is taken out
           of the flow by `qp-sheet-leave-active`), so a switch never splits the pill
           between two half-height panels and never leaves a blank gap either. -->
      <Transition name="qp-sheet" @enter="onSheetEnter" @leave="onSheetLeave">
        <!-- The tier menu. Every platform tier is listed, including the ones this
             account cannot stream: a locked row with its plan beside it explains
             the limit, while a hidden row just looks like the platform is broken. -->
        <div
          v-if="panel === 'quality'"
          key="quality"
          class="qp-capsule-sheet"
          role="dialog"
          :aria-label="t('player.quality.title')"
          @click.self="closeSheet"
        >
          <div class="qp-capsule-sheet-head">
            <span class="qp-capsule-sheet-title">{{ t('player.quality.title') }}</span>
            <button
              type="button"
              class="qp-capsule-sheet-close"
              :aria-label="t('player.quality.close')"
              @click="closeSheet"
            >
              <UIcon name="i-lucide-x" class="qp-capsule-icon" />
            </button>
          </div>

          <!-- "Follow the platform" is a choice in its own right, not a reset:
               it is what makes a song without a master play at its own ceiling
               instead of reporting a downgrade the listener cannot act on. -->
          <button
            type="button"
            class="qp-capsule-tier qp-capsule-auto"
            :class="followingPlatform ? 'is-current' : ''"
            role="option"
            :aria-selected="followingPlatform"
            @click="followPlatform"
          >
            <span class="qp-capsule-tier-copy">
              <span class="qp-capsule-tier-name">{{ t('player.quality.auto') }}</span>
              <span class="qp-capsule-tier-detail">{{ t('player.quality.autoHint') }}</span>
            </span>
            <UIcon
              v-if="followingPlatform"
              name="i-lucide-check"
              class="qp-capsule-tier-check"
              aria-hidden="true"
            />
          </button>

          <ul v-if="sheetTiers.length > 0" class="qp-capsule-tiers" role="listbox">
            <li v-for="entry in sheetTiers" :key="entry.id" role="presentation">
              <button
                type="button"
                role="option"
                class="qp-capsule-tier"
                :class="[entry.reachable ? '' : 'is-locked', isCurrent(entry) ? 'is-current' : '']"
                :aria-selected="isCurrent(entry)"
                :aria-disabled="entry.reachable ? undefined : 'true'"
                @click="pick(entry)"
              >
                <span class="qp-capsule-tier-copy">
                  <span class="qp-capsule-tier-name">{{ entry.label }}</span>
                  <span class="qp-capsule-tier-detail">
                    {{ tierDetail(entry) }}
                    <template v-if="lockText(entry)">
                      · {{ lockText(entry) }}
                    </template>
                  </span>
                </span>
                <span
                  v-if="planText(entry)"
                  class="qp-capsule-tier-plan"
                  :data-plan="entry.membership"
                >
                  <UIcon
                    :name="entry.reachable ? 'i-lucide-crown' : 'i-lucide-lock'"
                    class="qp-capsule-tier-plan-icon"
                    aria-hidden="true"
                  />
                  {{ planText(entry) }}
                </span>
                <UIcon
                  v-else-if="isCurrent(entry)"
                  name="i-lucide-check"
                  class="qp-capsule-tier-check"
                  aria-hidden="true"
                />
              </button>
            </li>
          </ul>
          <p v-else class="qp-capsule-sheet-note">
            {{ t('player.quality.empty') }}
          </p>

          <p v-if="shortfallText" class="qp-capsule-sheet-note">
            {{ shortfallText }}
          </p>
        </div>

        <!-- The level slider. It trims QuickPlay's own stream, so the machine's
             output volume stays where the room needs it — that separation is the
             whole point of this control. -->
        <div
          v-else-if="panel === 'volume'"
          key="volume"
          class="qp-capsule-sheet"
          role="group"
          :aria-label="t('player.volume.title')"
          @click.self="closeSheet"
        >
          <div class="qp-capsule-sheet-head">
            <span class="qp-capsule-sheet-title">{{ t('player.volume.title') }}</span>
            <button
              type="button"
              class="qp-capsule-sheet-close"
              :aria-label="t('player.volume.close')"
              @click="closeSheet"
            >
              <UIcon name="i-lucide-x" class="qp-capsule-icon" />
            </button>
          </div>

          <div class="qp-capsule-volume">
            <button
              type="button"
              class="qp-capsule-volume-mute"
              :class="level.muted ? 'is-muted' : ''"
              :aria-label="level.muted ? t('player.volume.unmute') : t('player.volume.mute')"
              :aria-pressed="level.muted"
              @click="toggleMuted()"
            >
              <UIcon :name="volumeIcon" class="qp-capsule-icon" />
            </button>

            <!-- A native range: it already handles drag, click-to-jump, and every
                 keyboard and assistive-technology contract, which a painted track
                 would have to reimplement badly. Styling is in `player.css`. -->
            <input
              v-model.number="volumeInput"
              type="range"
              class="qp-capsule-volume-range"
              min="0"
              max="100"
              step="1"
              :aria-label="t('player.volume.level')"
              :aria-valuetext="`${volumePercent}%`"
              :style="{ '--qp-level': `${volumePercent}%` }"
            >
            <span class="qp-capsule-volume-value">{{ volumePercent }}%</span>
          </div>

          <p class="qp-capsule-sheet-note">
            {{ t('player.volume.hint') }}
          </p>
        </div>
      </Transition>
    </div>
  </div>
</template>
