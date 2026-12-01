// Shared by the main process and the sandboxed preload. No Electron or Node imports.

/** Renderer → main: show the overlay, or hide it when it is up. */
export const LYRICS_TOGGLE = 'quickplay:lyrics:toggle'
/** Renderer → main: hide the overlay. */
export const LYRICS_HIDE = 'quickplay:lyrics:hide'
/**
 * Renderer → main: the overlay page has mounted and is listening.
 *
 * A window can be told to show before its page finished hydrating, and an IPC
 * message sent before that point is simply lost. Waiting for this handshake is
 * what guarantees the card gets the clock and the entrance cue exactly once.
 */
export const LYRICS_READY = 'quickplay:lyrics:ready'
/** Renderer → main: the capsule (or the overlay) wants the current state pushed back. */
export const LYRICS_SYNC = 'quickplay:lyrics:sync'
/** Renderer → main: lock or unlock. A locked window lets clicks pass through. */
export const LYRICS_LOCK = 'quickplay:lyrics:lock'
/**
 * Main → overlay: the pointer is inside the card.
 *
 * A click-through window does not receive moves while another app is focused,
 * so the main process watches the cursor and tells the page when to show the
 * panel or the unlock control.
 */
export const LYRICS_HOVER = 'quickplay:lyrics:hover'
/** Renderer → main: the lyric type, in CSS pixels. */
export const LYRICS_FONT = 'quickplay:lyrics:font'
/** Capsule → main: a playback sample to forward to the overlay. */
export const LYRICS_CLOCK = 'quickplay:lyrics:clock'
/** Main → overlay: the card is on screen; play the entrance. */
export const LYRICS_SHOWN = 'quickplay:lyrics:shown'
/** Main → overlay: the card is going away; play the exit. */
export const LYRICS_HIDDEN = 'quickplay:lyrics:hidden'
/** Main → capsule and overlay: open, locked, and the current type size. */
export const LYRICS_STATE = 'quickplay:lyrics:state'
/**
 * Overlay → main: rectangles, in window CSS pixels, that sit beside the
 * glyphs rather than on them. The main process samples those pixels.
 */
export const LYRICS_PROBE = 'quickplay:lyrics:probe'
/** Main → overlay: relative luminance of the backdrop behind the line. */
export const LYRICS_INK = 'quickplay:lyrics:ink'
