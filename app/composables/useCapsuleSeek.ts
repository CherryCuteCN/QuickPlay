/**
 * The capsule's seek bar state: three positions that must never be confused.
 *
 * - `ratio` is what is *playing* — the fill and the thumb.
 * - `scrubRatio` is where a drag has got to; it takes over `ratio` while held.
 * - `hoverRatio` is what the pointer is merely *over*. It never moves the
 *   playhead; it only feeds the ghost line and the time bubble.
 *
 * Keeping them apart is the whole point: a listener deciding where to jump needs
 * to see the target under the cursor before committing, and a bar that only
 * answers while held is a guess until it is too late to back out.
 *
 * The ratios arrive from the bar component, which measures its own element — the
 * geometry belongs with the DOM node, this state belongs with the session.
 */

/** How far one nudge of the arrow keys moves, in seconds. */
export const SEEK_NUDGE_SECONDS = 5

export function useCapsuleSeek(options: {
  /** Total length in seconds; 0 while the stream is still resolving. */
  duration: () => number
  /** Where playback actually is, in seconds. */
  position: () => number
  /** Whether a track is loaded; an empty pill has nothing to scrub. */
  hasTrack: () => boolean
  seek: (seconds: number) => void
}) {
  const scrubbing = ref(false)
  const scrubRatio = ref(0)
  const hovering = ref(false)
  const hoverRatio = ref(0)

  const ratio = computed(() => {
    if (scrubbing.value)
      return scrubRatio.value
    if (options.duration() <= 0)
      return 0
    return Math.min(Math.max(options.position() / options.duration(), 0), 1)
  })

  /**
   * Whether the time bubble is showing.
   *
   * It reports the target the pointer is over, not the playhead. The bubble rides
   * the pointer, so it fades in place instead of appearing above the bar out of
   * nowhere.
   */
  const previewing = computed(() => (
    options.hasTrack()
    && options.duration() > 0
    && (scrubbing.value || hovering.value)
  ))

  /** The ratio the bubble and its own position report; the playhead stays put. */
  const previewRatio = computed(() => (scrubbing.value ? scrubRatio.value : hoverRatio.value))

  /** A drag started at `ratio` (0..1). */
  function begin(next: number): void {
    scrubbing.value = true
    scrubRatio.value = next
    hoverRatio.value = next
  }

  /** The pointer moved while dragging. */
  function move(next: number): void {
    hoverRatio.value = next
    if (scrubbing.value)
      scrubRatio.value = next
  }

  /** The pointer arrived without a button down: preview only. */
  function hover(next: number): void {
    if (!options.hasTrack() || options.duration() <= 0)
      return
    hoverRatio.value = next
    hovering.value = true
  }

  function leave(): void {
    hovering.value = false
  }

  /**
   * A drag ended at `ratio`.
   *
   * `stillOver` re-derives hover: pointer capture suppresses the boundary events
   * for the duration of a drag, so the bar cannot know on its own whether the
   * release happened over itself or off the end of the screen.
   */
  function end(next: number, stillOver: boolean): void {
    if (!scrubbing.value)
      return
    scrubbing.value = false
    hovering.value = stillOver && options.hasTrack() && options.duration() > 0
    options.seek(Math.max(next * options.duration(), 0))
  }

  /** Arrow-key step, clamped to the track. */
  function nudge(delta: number): void {
    const total = options.duration()
    if (total <= 0)
      return
    options.seek(Math.min(Math.max(options.position() + delta, 0), total))
  }

  /** Drops the preview, for when a drawer takes the rail away under the pointer. */
  function clearPreview(): void {
    hovering.value = false
  }

  return {
    scrubbing,
    hovering,
    ratio,
    previewing,
    previewRatio,
    begin,
    move,
    hover,
    leave,
    end,
    nudge,
    clearPreview,
  }
}

export type CapsuleSeekState = ReturnType<typeof useCapsuleSeek>
