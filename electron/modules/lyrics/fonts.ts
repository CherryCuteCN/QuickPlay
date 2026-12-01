import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { app, dialog, type BrowserWindow } from 'electron'
import {
  LYRIC_FACE_EXTENSIONS,
  LYRIC_FACE_FILE_LIMIT,
  LYRIC_FACE_NAME_LIMIT,
  type LyricFaceFile,
  type LyricFacePick,
} from '../../../shared/lyrics.js'

/**
 * A font file the listener picked for the lyric card.
 *
 * The file is copied into the app's own data directory rather than referenced
 * where it was found: a font in a Downloads folder gets cleaned out, one on a
 * removable drive disappears, and a card that silently fell back to a system face
 * weeks later would look like the setting was never saved. One file is kept — the
 * current one — so switching faces does not accumulate orphaned megabytes.
 *
 * Nothing here parses or validates the font itself. The renderer hands the bytes to
 * `FontFace`, which is the only thing that can actually tell whether the file is a
 * font, and it fails harmlessly if it is not.
 */

/** Where the single kept file lives, one path per accepted extension. */
function stashDir(): string {
  return join(app.getPath('userData'), 'lyrics-face')
}

function stashPath(extension: string): string {
  return join(stashDir(), `face${extension}`)
}

/** The stored file's extension, or null when the directory holds none. */
function storedExtension(): string | null {
  for (const extension of LYRIC_FACE_EXTENSIONS) {
    if (existsSync(stashPath(extension)))
      return extension
  }
  return null
}

/** Whether a font file is actually on disk, for reconciling a saved name with reality. */
export function hasFaceFile(): boolean {
  return storedExtension() !== null
}
/**
 * Removes whatever file is stored.
 *
 * Called both by the explicit "use the app face" action and before a new file is
 * copied over an old one with a different extension — leaving `face.ttf` and
 * `face.otf` side by side would make "which one is active" depend on the order of
 * `LYRIC_FACE_EXTENSIONS`, which is not a rule anyone should have to know.
 */
export function clearFaceFile(): void {
  for (const extension of LYRIC_FACE_EXTENSIONS) {
    const target = stashPath(extension)
    if (!existsSync(target))
      continue
    try {
      rmSync(target)
    }
    catch {
      // A file we cannot remove is still a file we will not load: the state stops
      // naming it, so the card falls back to the family stack.
    }
  }
}

function isFontExtension(name: string): boolean {
  return (LYRIC_FACE_EXTENSIONS as readonly string[]).includes(extname(name).toLowerCase())
}

/**
 * Asks for a font file and adopts it.
 *
 * Asynchronous on purpose: this dialog is open for as long as the listener browses,
 * and a synchronous picker would block the main process — which is also the process
 * relaying the playback clock to the overlay — for that whole time.
 *
 * The returned name is null when the listener cancelled, and also when the picked
 * file is unusable; `rejected` distinguishes the second case so the page can say
 * why rather than looking like the press did nothing.
 */
export async function pickFaceFile(parent: BrowserWindow | null): Promise<LyricFacePick> {
  const options: Electron.OpenDialogOptions = {
    title: 'Choose a font for the lyric card',
    // A native dialog with a filter is the only picker that can show an arbitrary
    // file: the sandboxed renderer cannot read a path at all, so the bytes have to
    // come back through the main process either way.
    properties: ['openFile'],
    filters: [{ name: 'Fonts', extensions: LYRIC_FACE_EXTENSIONS.map(extension => extension.slice(1)) }],
  }
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options)
  const source = result.filePaths[0]
  if (result.canceled || !source)
    return { name: null, rejected: null }
  if (!isFontExtension(source))
    return { name: null, rejected: null }
  try {
    if (statSync(source).size > LYRIC_FACE_FILE_LIMIT)
      return { name: null, rejected: 'too-large' }
  }
  catch {
    return { name: null, rejected: null }
  }

  const extension = extname(source).toLowerCase()
  try {
    mkdirSync(stashDir(), { recursive: true })
    clearFaceFile()
    copyFileSync(source, stashPath(extension))
  }
  catch {
    clearFaceFile()
    return { name: null, rejected: null }
  }
  return { name: basename(source).slice(0, LYRIC_FACE_NAME_LIMIT), rejected: null }
}

/**
 * The stored font as bytes, for the renderer to register as a `FontFace`.
 *
 * Bytes rather than a URL: the packaged app serves its pages from a custom scheme
 * and dev serves them over http, so a `font-src` rule that covered both would have
 * to widen the policy. A `FontFace` built from an `ArrayBuffer` is not a URL load at
 * all, so it works in both and needs no CSP change.
 *
 * Read asynchronously: the file can be tens of megabytes, and this handler shares the
 * main process with the playback clock the overlay is being fed.
 */
export async function readFaceFile(): Promise<LyricFaceFile | null> {
  const extension = storedExtension()
  if (!extension)
    return null
  const file = stashPath(extension)
  try {
    if (statSync(file).size > LYRIC_FACE_FILE_LIMIT)
      return null
    const data = await readFile(file)
    // A copy, not a view: the buffer is structured-cloned across the bridge and a
    // pooled Buffer would carry the whole pool with it.
    const bytes = new Uint8Array(data.byteLength)
    bytes.set(data)
    return { data: bytes.buffer }
  }
  catch {
    return null
  }
}
