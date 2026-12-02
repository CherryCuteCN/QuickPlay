/**
 * The playback state a native menu can paint.
 *
 * Kept apart from `main.ts` so it stays testable: the tray menu's rows are the
 * only reader, and what they need is a much smaller, slower-changing slice than
 * the snapshot the renderer publishes.
 *
 * No Electron imports — the types come from the shared contract.
 */

import type { MediaState } from './contract.js'

export interface MediaTransport {
  status: MediaState['status']
  /** Title of the current track; empty before anything has played. */
  title: string
}

export const EMPTY_TRANSPORT: MediaTransport = {
  status: 'stopped',
  title: '',
}

/**
 * Projects a playback snapshot onto the fields a menu reads.
 *
 * Position is deliberately dropped. The renderer republishes on every
 * `timeupdate`, and a menu that changed four times a second would be rebuilt —
 * or, on macOS, repainted under an open menu — for a value it never displays.
 */
export function transportFrom(state: MediaState): MediaTransport {
  return {
    status: state.status,
    title: state.track?.title ?? '',
  }
}

/** Whether two snapshots would paint the same menu. */
export function sameTransport(left: MediaTransport, right: MediaTransport): boolean {
  return left.status === right.status && left.title === right.title
}
