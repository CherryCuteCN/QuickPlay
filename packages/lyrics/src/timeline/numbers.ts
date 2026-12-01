/**
 * The small numeric helpers the planner and the playhead share.
 *
 * Extracted so `clamp` is defined once: the reveal, the tempo bounds, and the
 * playhead's progress all clamp, and three copies of it would be three places
 * to get an inverted range wrong.
 */

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * A low quantile, which is what an uncontaminated tempo estimate needs.
 *
 * Every sample the tempo uses is `slot / weight`, and every slot is inflated by
 * however long the band held the note. So the *median* of a set of samples
 * describes "singing plus holding" — the thing to avoid — while a low quantile
 * describes the lines that had no room to hold at all. `q` is 0..1.
 */
export function quantile(values: readonly number[], q: number): number {
  if (values.length === 0)
    return Number.NaN
  const sorted = [...values].sort((left, right) => left - right)
  const index = clamp(Math.floor((sorted.length - 1) * q), 0, sorted.length - 1)
  return sorted[index]!
}

/** A finite number, or null — for the optional timestamps a provider sends. */
export function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
