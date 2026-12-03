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
/** Renderer → main: change one supplemental lyric display preference. */
export const LYRICS_DISPLAY = 'quickplay:lyrics:display'
/**
 * Renderer → main: the lyric face, as a CSS font-family list.
 *
 * Its own channel rather than a field on `LYRICS_FONT`: the capsule's stepper
 * and the settings picker change different things, and a single message that
 * carried both would have to resend a value neither was editing.
 */
export const LYRICS_FACE = 'quickplay:lyrics:face'
/**
 * Renderer → main (invoke): open the font picker and adopt the chosen file.
 *
 * A dialog is main-process work — a sandboxed renderer cannot read a path, and only
 * the main process can show a native sheet — so this is an `invoke` rather than a
 * fire-and-forget `send`: the page needs the file's name back for its status line.
 */
export const LYRICS_FACE_PICK = 'quickplay:lyrics:face-pick'
/** Renderer → main: drop the stored font file and go back to the family stack. */
export const LYRICS_FACE_CLEAR = 'quickplay:lyrics:face-clear'
/**
 * Main → overlay and settings: a new font file is installed.
 *
 * Sent instead of the bytes: the file can be tens of megabytes, so each window that
 * paints lyric type pulls it through `LYRICS_FACE_LOAD` — and a window opened later
 * gets the current file from that same call rather than from a replayed message.
 */
export const LYRICS_FACE_CHANGED = 'quickplay:lyrics:face-changed'
/**
 * Renderer → main (invoke): the stored font's bytes, for `FontFace` registration.
 *
 * Bytes rather than a url because the packaged app runs under a strict policy on a
 * custom scheme while dev runs over http; an in-memory `FontFace` satisfies both
 * without widening `font-src`.
 */
export const LYRICS_FACE_LOAD = 'quickplay:lyrics:face-load'
/** Capsule → main: a playback sample to forward to the overlay. */
export const LYRICS_CLOCK = 'quickplay:lyrics:clock'
/** Main → overlay: the card is on screen; play the entrance. */
export const LYRICS_SHOWN = 'quickplay:lyrics:shown'
/** Main → overlay: the card is going away; play the exit. */
export const LYRICS_HIDDEN = 'quickplay:lyrics:hidden'
/** Main → capsule and overlay: open, locked, and the current type size. */
export const LYRICS_STATE = 'quickplay:lyrics:state'
