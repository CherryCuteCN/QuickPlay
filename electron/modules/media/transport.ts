/**
 * The playback state a native menu can paint.
 *
 * Kept apart from `main.ts` so it stays testable: the tray menu's rows are the
 * only reader, and what they need is a much smaller, slower-changing slice than
 * the snapshot the renderer publishes.
 *
 * No Electron imports — the types come from the shared contract.
 */

import type { MediaMode, MediaState } from './contract.js'

export interface MediaTransport {
  status: MediaState['status']
  /** Title of the current track; empty before anything has played. */
  title: string
  /** How playback continues at the end of a track; the menu's mode row reads it. */
  mode: MediaMode
}

export const EMPTY_TRANSPORT: MediaTransport = {
  status: 'stopped',
  title: '',
  mode: 'order',
}

/**
 * Projects a playback snapshot onto the fields a menu reads.
 *
 * Position is deliberately dropped. The renderer republishes on every
 * `timeupdate`, and a menu that changed four times a second would be rebuilt —
 * or, on macOS, repainted under an open menu — for a value it never displays.
 * The play mode is kept because it is the one transport setting the menu also
 * *writes*, so its row has to report the mode the listener just landed on.
 */
export function transportFrom(state: MediaState): MediaTransport {
  return {
    status: state.status,
    title: state.track?.title ?? '',
    mode: state.mode,
  }
}

/** Whether two snapshots would paint the same menu. */
export function sameTransport(left: MediaTransport, right: MediaTransport): boolean {
  return left.status === right.status && left.title === right.title && left.mode === right.mode
}
