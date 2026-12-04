/**
 * Share one in-flight async lookup between concurrent callers.
 *
 * The settings window can ask for the account several times in a row: both
 * settings pages refresh on mount, and switching between them tears one down and
 * mounts the other, so clicking through the sidebar fires a burst of asks for the
 * same account. Without this, every one of those is a full pair of upstream
 * requests, and a slower earlier answer could land after a newer one and paint
 * stale data.
 *
 * Deliberately not a cache: a caller that arrives after the flight finished gets
 * a new lookup. Caching here would quietly turn "ask upstream now" into "maybe
 * not", which is the behaviour the settings row exists to avoid.
 */

export interface SingleFlight<T> {
  /**
   * Runs `task`, or joins the run already in progress.
   *
   * The promise is shared, so all callers observe the same value or the same
   * rejection. Nothing is memoised once it settles.
   */
  run: (task: () => Promise<T>) => Promise<T>
  /**
   * Forgets the in-flight task, so later callers start a new one.
   *
   * For the account lookup this is part of signing out: a result still on its
   * way describes the account that just left, and must not be handed to the next
   * listener. Callers already awaiting the old promise still receive its value —
   * they are about to be torn down anyway — but nobody new will join it.
   */
  reset: () => void
  /** True while a task is running; mainly for tests and diagnostics. */
  readonly busy: boolean
}

export function createSingleFlight<T>(): SingleFlight<T> {
  let inFlight: Promise<T> | null = null

  return {
    get busy() {
      return inFlight !== null
    },
    run(task: () => Promise<T>): Promise<T> {
      if (inFlight)
        return inFlight
      const running = task().finally(() => {
        // Cleared on both outcomes: a failed lookup must not pin every later
        // caller to the same rejection.
        if (inFlight === running)
          inFlight = null
      })
      inFlight = running
      return running
    },
    reset() {
      inFlight = null
    },
  }
}
