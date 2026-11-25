/**
 * Host surfaces the engine drives: the audio element and the OS media panel.
 *
 * Both are declared as narrow contracts so a browser, an Electron renderer, or
 * a test stub can satisfy them without this package importing a host SDK.
 */

export type { AudioElementLike } from './audio'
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
