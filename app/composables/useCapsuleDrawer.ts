/**
 * The capsule's drawer: one window slot, and the resize that reveals it.
 *
 * The pill *is* the window, so opening a panel is a window resize and not a CSS
 * transform — anything drawn past 100% height is clipped by the host, and a
 * transform would only move the clipped shape around. Driving the resize frame by
 * frame makes the pill open like a drawer instead of snapping to a new size.
 *
 * Only one panel can be open, on purpose: the window grows by the height of
 * whatever is expanded, and allowing two at once would either clip the second or
 * demand a taller cap for a menu nobody looks at together.
 */

import gsap from 'gsap'
import { motionReduced } from '~/utils/motion'

export type CapsulePanel = 'quality' | 'volume'

/** The collapsed pill height; must match `CAPSULE_HEIGHT` in the host. */
const PILL_HEIGHT = 84
/** How long the pill takes to grow into a panel. */
const SHEET_OPEN_MS = 0.26
/** And to shrink back out of one. Opening is watchable, closing just gets out of
 *  the way. The CSS `qp-sheet` leave duration is matched to this number. */
const SHEET_CLOSE_MS = 0.18

export function useCapsuleDrawer(options: {
  /** Whether there is a track; an empty pill opens nothing. */
  enabled: () => boolean
  /** Runs once a panel opens, so the caller can fetch its data. */
  onOpen: (panel: CapsulePanel) => void
  /** While a panel is on screen the pointer preview on the rail is meaningless. */
  onCover: () => void
}) {
  const panel = ref<CapsulePanel | null>(null)

  /** Whether the pill is taller than its collapsed height — a drawer is opening,
   *  open, or still closing. Drives the seek bar, which belongs to the collapsed
   *  pill and must not sit over a panel. */
  const drawerOpen = ref(false)

  /** The panel currently on screen, kept so a late tier list can re-measure it. */
  let sheet: HTMLElement | null = null
  /** The last height handed to the host, so a tween never re-sends a frame. */
  let sentHeight = PILL_HEIGHT
  /** The resize tween in flight, if any. One at a time: growth and collapse share
   *  the same channel, and a second tween must cut the first rather than fight it. */
  let heightTween: gsap.core.Tween | undefined
  /** Set while the pill is leaving, so a leave firing under a hidden window is a
   *  no-op instead of a second collapse. */
  let leaving = false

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
   * The start height is read back from the viewport rather than remembered, because
   * the host clamps what the page asks for (a sheet taller than its cap) and the
   * window would otherwise be asked to tween from a height it never had. That also
   * makes a re-measure of an unchanged panel a no-op, since target and current match.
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
    const size = { height: from }
    heightTween = gsap.to(size, {
      height: target,
      duration: target > from ? SHEET_OPEN_MS : SHEET_CLOSE_MS,
      // Opening decelerates into place; closing accelerates out of it — the two
      // halves of one movement, so toggling back and forth has no seam.
      ease: target > from ? 'power2.out' : 'power2.inOut',
      onUpdate: () => reportHeight(size.height),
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
   * The height the window must have to show `el` in full.
   *
   * The pill is a flex column squeezed into whatever room the collapsed capsule
   * left, so the panel's laid-out height says nothing about how tall it wants to be
   * and only `scrollHeight` still knows. `offsetTop` is the row above it (the pill is
   * the offset parent, since it is positioned), which keeps this correct if the
   * cover row is ever restyled.
   */
  function sheetHeight(el: HTMLElement): number {
    // The pill's own 1px border, top and bottom: `offsetTop` starts inside it and
    // the window's height includes it.
    const pillBorders = 2
    // A panel's border is outside `scrollHeight` too (only its padding is inside).
    const sheetBorders = el.offsetHeight - el.clientHeight
    // The tier list is its own scroll box, so once the window is clamped the sheet's
    // scrollHeight stops at the visible rows. The hidden ones still have to be asked
    // for, or the lower rungs stay clipped and cannot be selected.
    const list = el.querySelector<HTMLElement>('.qp-capsule-tiers')
    const listOverflow = list ? Math.max(0, list.scrollHeight - list.clientHeight) : 0
    return pillBorders + el.offsetTop + el.scrollHeight + listOverflow + sheetBorders
  }

  /**
   * Grows the window to whatever the panel just rendered.
   *
   * The element comes from the transition hook rather than a template ref: while a
   * panel swaps for the other one both are briefly in the DOM, and a shared ref
   * would be cleared by the leaving copy. Holding the node here means the tier list
   * arriving late can re-measure the panel actually on screen.
   */
  function onSheetEnter(el: Element): void {
    sheet = el as HTMLElement
    tweenHeight(sheetHeight(sheet))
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
    sheet = null
    // The panel shrinks away while the window shrinks under it, so the pill's bottom
    // edge stays put and the drawer reads as one movement.
    tweenHeight(PILL_HEIGHT)
  }

  /** Re-measures an open panel, for content that landed after it opened. */
  function remeasure(): void {
    if (!import.meta.client || !sheet)
      return
    tweenHeight(sheetHeight(sheet))
  }

  function toggle(next: CapsulePanel): void {
    if (!options.enabled())
      return
    // Opening a drawer takes the seek bar away, so the preview it was showing has to
    // go with it rather than linger over the sheet.
    options.onCover()
    if (panel.value === next) {
      panel.value = null
      return
    }
    panel.value = next
    options.onOpen(next)
  }

  function close(): void {
    panel.value = null
  }

  /**
   * Snaps the window back to the collapsed pill.
   *
   * Called when the pill is hidden: a hidden window stops painting, so any open
   * panel has to be gone before the exit plays, and the height snaps rather than
   * tweens because the pill is already fading out — a resize under a fading glyph
   * reads as a shudder.
   */
  function collapseNow(): void {
    leaving = true
    heightTween?.kill()
    heightTween = undefined
    sheet = null
    drawerOpen.value = false
    sentHeight = Math.round(window.innerHeight || PILL_HEIGHT)
    reportHeight(PILL_HEIGHT)
    panel.value = null
  }

  /** A fresh entrance is no longer mid-departure, so the collapse guard is cleared. */
  function reopen(): void {
    leaving = false
  }

  onScopeDispose(() => {
    heightTween?.kill()
    heightTween = undefined
  })

  return {
    panel,
    drawerOpen,
    toggle,
    close,
    onSheetEnter,
    onSheetLeave,
    remeasure,
    collapseNow,
    reopen,
  }
}

export type CapsuleDrawer = ReturnType<typeof useCapsuleDrawer>
