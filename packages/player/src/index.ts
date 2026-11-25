/**
 * Public surface of the player package.
 *
 * The engine is UI-agnostic. Renderers keep one player instance and mirror
 * `getSnapshot()` into their own reactive state through `subscribe`.
 *
 * Layout:
 * - `engine/`   — the engine, its queue, and stream attachment
 * - `model/`    — snapshot, track, and quality types plus helpers
 * - `platform/` — the audio element and OS media-panel contracts it drives
 *
 * Everything below is re-exported through flat names, so callers never need to
 * know which layer a symbol lives in.
 */

export { createPlayer, createQueue, normalizeMediaUrl, openStream } from './engine'
export type {
  Player,
  PlayerOptions,
  PlayerQueue,
  QueueOptions,
  RepeatMode,
  ResolvedStream,
  StreamHandle,
  StreamResolver,
} from './engine'

export {
  artworkUrl,
  createQualityPreference,
  deliveredLabel,
  nextQuality,
  preferredQuality,
  QUALITY_STORAGE_KEY,
  qualityLabel,
  readSavedQuality,
  selectableQualities,
  tierOfQuality,
  toAudioQuality,
  toTrack,
} from './model'
export type {
  PlayerListener,
  PlayerSnapshot,
  PlayerStatus,
  PlayerTrack,
  QualityOutcome,
  QualityPreference,
  QualityPreferenceOptions,
  QualityStorage,
  ResolveQuality,
  TrackSource,
} from './model'

export { createMediaSession } from './platform'
export type {
  AudioElementLike,
  MediaSession,
  MediaSessionCommand,
  MediaSessionHandlers,
  MediaSessionOptions,
  SystemMediaBridge,
  SystemMediaCommandEvent,
  SystemMediaState,
  SystemMediaStatus,
  SystemMediaTrack,
} from './platform'
