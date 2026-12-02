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

export { createPlayer, createQueue, createPrefetcher, normalizeMediaUrl, openStream } from './engine'
export type {
  Player,
  PlayerOptions,
  PlayerQueue,
  Prefetcher,
  PrefetchOptions,
  QueueOptions,
  ResolvedStream,
  StreamHandle,
  StreamResolver,
} from './engine'

export {
  artworkUrl,
  bufferedAhead,
  clampVolume,
  createModePreference,
  createQualityPreference,
  createVolumePreference,
  deliveredLabel,
  isBufferedAt,
  isPlayMode,
  LEGACY_REPEAT_STORAGE_KEY,
  loopStatusOf,
  loops,
  MODE_STORAGE_KEY,
  nextPlayMode,
  nextQuality,
  PLAY_MODE_CYCLE,
  preferredQuality,
  QUALITY_STORAGE_KEY,
  qualityLabel,
  readBuffered,
  readSavedMode,
  readSavedQuality,
  readSavedVolume,
  sameBuffered,
  selectableQualities,
  shuffles,
  tierOfQuality,
  toAudioQuality,
  toTrack,
  VOLUME_STEP,
  VOLUME_STORAGE_KEY,
  volumeTier,
} from './model'
export type {
  BufferedRange,
  ModePreference,
  ModePreferenceOptions,
  ModeStorage,
  PlayMode,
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
  VolumePreference,
  VolumePreferenceOptions,
  VolumeState,
  VolumeStorage,
  VolumeTier,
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
