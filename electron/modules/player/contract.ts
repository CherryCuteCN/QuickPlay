// Shared by the main process and the sandboxed preload. No Electron or Node imports.

/** Renderer → main: play this song in the capsule (does not surface it). */
export const PLAYER_PLAY = 'quickplay:player:play'
/** Renderer → main: hide the capsule. */
export const PLAYER_HIDE = 'quickplay:player:hide'
/**
 * Renderer → main: the capsule page has mounted and is listening.
 *
 * A window can be told to show before its page finished hydrating, and an IPC
 * message sent before that point is simply lost. Waiting for this handshake is
 * what guarantees the pill gets the song and the entrance cue exactly once.
 */
export const PLAYER_READY = 'quickplay:player:ready'
/** Main → renderer: the song the capsule should load. */
export const PLAYER_TRACK = 'quickplay:player:track'
/**
 * Renderer → main: the capsule moved on to another entry of its queue.
 *
 * Auto-advance happens inside the capsule's engine, so the host's idea of "the
 * song playing" would otherwise still be the one that was picked. Without this a
 * capsule reload replays that first pick and restarts a session that had already
 * moved down the queue. Only playback state travels — nothing here is journaled.
 */
export const PLAYER_FOLLOW = 'quickplay:player:follow'
/** Main → renderer: the pill is on screen; play the entrance. */
export const PLAYER_SHOWN = 'quickplay:player:shown'
/** Main → renderer: the pill is going away; play the exit. */
export const PLAYER_HIDDEN = 'quickplay:player:hidden'
/**
 * Renderer → main: grow or shrink the capsule for the tier menu.
 *
 * The window *is* the pill, so a picker cannot overflow it — asking the main
 * process for a taller window is the only way to show one without clipping it.
 * The renderer sends the height it needs; the main process keeps the pill
 * anchored to the Dock edge so it never jumps.
 */
export const PLAYER_RESIZE = 'quickplay:player:resize'
