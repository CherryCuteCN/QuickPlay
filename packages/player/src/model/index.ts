/**
 * Pure data the engine reads and writes.
 *
 * Nothing here touches an audio element or an OS surface, which keeps these
 * types safe to import from any layer (including the renderer's own state).
 */

export type { BufferedRange, PlayerListener, PlayerSnapshot, PlayerStatus, PlayerTrack } from './state'
export { bufferedAhead, isBufferedAt, readBuffered, sameBuffered } from './buffered'
export {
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
} from './quality'
export type {
  QualityOutcome,
  QualityPreference,
  QualityPreferenceOptions,
  QualityStorage,
  ResolveQuality,
} from './quality'
export { artworkUrl, toTrack } from './track'
export type { TrackSource } from './track'
export {
  createModePreference,
  isPlayMode,
  LEGACY_REPEAT_STORAGE_KEY,
  loopStatusOf,
  loops,
  MODE_STORAGE_KEY,
  nextPlayMode,
  PLAY_MODE_CYCLE,
  readSavedMode,
  shuffles,
} from './mode'
export type {
  ModePreference,
  ModePreferenceOptions,
  ModeStorage,
  PlayMode,
} from './mode'
export {
  clampVolume,
  createVolumePreference,
  readSavedVolume,
  VOLUME_STEP,
  VOLUME_STORAGE_KEY,
  volumeTier,
} from './volume'
export type {
  VolumePreference,
  VolumePreferenceOptions,
  VolumeState,
  VolumeStorage,
  VolumeTier,
} from './volume'
