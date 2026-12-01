// The listener's own font file, registered for the lyric card.
//
// A picked file is not a URL the page can point at: the packaged app runs under a
// policy that allows only `font-src 'self' data:`, the dev server is another origin,
// and the file itself lives in the app's data directory rather than in the bundle.
// So the bytes come over the bridge and are handed to `FontFace`, which takes an
// `ArrayBuffer` and needs no URL at all — which is also why this works identically
// in both builds without touching the policy.
//
// The face is always registered under `LYRIC_FACE_FAMILY`; every surface that paints
// lyrics asks for that one name. A single in-flight read is shared, so the overlay
// and the settings preview opening together do not pull the same file twice.

import { LYRIC_FACE_FAMILY } from '#shared/lyrics'

/** The generation a registration belongs to, so a swap can tell it lost a race. */
let generation = 0
let inFlight: Promise<boolean> | null = null
/** Set once a read settles for a generation, so a repeat call answers without I/O. */
let settled: { generation: number, ok: boolean } | null = null
/** The `FontFace` currently in `document.fonts`, so a swap can remove it. */
let installed: FontFace | null = null

function faceSet(): FontFaceSet | null {
  return import.meta.client ? (document.fonts ?? null) : null
}

function uninstall(fonts: FontFaceSet): void {
  if (installed)
    fonts.delete(installed)
  installed = null
}

/**
 * Reads the stored font and registers it under {@link LYRIC_FACE_FAMILY}.
 *
 * Resolves true when a face is installed, false when there is no file, the bridge is
 * missing, or the file did not parse. None of those is fatal: the card's family list
 * keeps the listener's stack behind the installed face, so a broken file degrades to
 * the stack rather than to nothing.
 */
export function ensureLyricFace(): Promise<boolean> {
  const fonts = faceSet()
  const bridge = import.meta.client ? window.quickplay?.lyrics : undefined
  if (!fonts || !bridge)
    return Promise.resolve(false)
  if (settled && settled.generation === generation)
    return Promise.resolve(settled.ok)
  if (inFlight)
    return inFlight

  const mine = generation
  const run = (async (): Promise<boolean> => {
    const file = await bridge.loadFace().catch(() => null)
    // A swap landed while this read was in flight. The newer call owns the
    // registration, so this one reports "nothing installed" and leaves the DOM alone.
    if (mine !== generation)
      return false
    uninstall(fonts)
    if (!file) {
      settled = { generation: mine, ok: false }
      return false
    }
    try {
      const face = new FontFace(LYRIC_FACE_FAMILY, file.data)
      await face.load()
      if (mine !== generation)
        return false
      fonts.add(face)
      installed = face
      settled = { generation: mine, ok: true }
      return true
    }
    catch {
      settled = { generation: mine, ok: false }
      return false
    }
  })()
  inFlight = run
  void run.finally(() => {
    if (inFlight === run)
      inFlight = null
  })
  return run
}

/**
 * Drops the registered face so the next {@link ensureLyricFace} re-reads the file.
 *
 * Called when the main process reports an install or a removal. Bumping the
 * generation is what makes a read that is already in flight realise it lost the race:
 * it resolves without touching the DOM and without latching a result, so the caller
 * that bumped the generation starts a fresh read against the new file.
 */
export function invalidateLyricFace(): void {
  generation += 1
  settled = null
  // Not merely left to settle: a caller that invalidates and immediately asks for the
  // face again would otherwise be handed the doomed read's promise and get its `false`.
  inFlight = null
}
