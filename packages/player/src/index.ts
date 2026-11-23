/**
 * Public surface of the player package.
 *
 * The engine is UI-agnostic. Renderers keep one player instance and mirror
 * `getSnapshot()` into their own reactive state through `subscribe`.
 */

export type { AudioElementLike } from './audio'
export { mseAvailable, MSE_AUDIO_TYPES, streamableAudioTypes, supportsMseType } from './mse'
export { createPlayer } from './player'
export type { Player, PlayerOptions, ResolvedStream, StreamResolver } from './player'
export {
  createQualityPreference,
  preferredQuality,
  QUALITY_STORAGE_KEY,
  qualityLabel,
  readSavedQuality,
  toAudioQuality,
} from './quality'
export type {
  QualityOutcome,
  QualityPreference,
  QualityPreferenceOptions,
  QualityStorage,
  ResolveQuality,
} from './quality'
export { createQueue } from './queue'
export type { PlayerQueue, QueueOptions, RepeatMode } from './queue'
export { createMediaSession } from './session'
export type {
  MediaSession,
  MediaSessionCommand,
  MediaSessionHandlers,
  MediaSessionOptions,
  SystemMediaBridge,
  SystemMediaCommandEvent,
  SystemMediaState,
  SystemMediaStatus,
  SystemMediaTrack,
} from './session'
export type { PlayerListener, PlayerSnapshot, PlayerStatus, PlayerTrack } from './state'
export { detectStreamFormat, normalizeMediaUrl, openStream } from './stream'
export type { OpenStreamOptions, StreamErrorMessage, StreamFormat, StreamHandle } from './stream'
export { artworkUrl, toTrack } from './track'
export type { TrackSource } from './track'
