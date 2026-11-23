/**
 * Public surface of the player package.
 *
 * The engine is UI-agnostic. Renderers keep one player instance and mirror
 * `getSnapshot()` into their own reactive state through `subscribe`.
 */

export type { AudioElementLike } from './audio'
export { createPlayer } from './player'
export type { Player, PlayerOptions } from './player'
export { createQueue } from './queue'
export type { PlayerQueue, QueueOptions, RepeatMode } from './queue'
export type { PlayerListener, PlayerSnapshot, PlayerStatus, PlayerTrack } from './state'
export { toTrack } from './track'
export type { TrackSource } from './track'
