// Shared by the main process and the sandboxed preload. No Electron or Node imports.

/**
 * Renderer → main: the lyric sheet for one song, across any provider.
 *
 * The overlay is a separate renderer and the sheet is the only thing it needs
 * from a provider — the words and their timings. Asking for it by provider id
 * keeps the overlay free of a platform branch, which is what makes adding a
 * platform a main-process change only.
 */
export const LYRIC_SHEET = 'quickplay:lyric:sheet'
