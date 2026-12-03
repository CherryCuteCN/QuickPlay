import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

const windowsDevice = /^(?:con|prn|aux|nul|(?:com|lpt)[0-9¹²³])(?:\.|$)/i

function isWithin(root: string, file: string): boolean {
  const path = relative(root, file)
  return path !== '' && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

export function findPublicFile(root: string, pathname: string): string | null {
  let segments: string[]
  try {
    segments = decodeURIComponent(pathname).split('/').filter(Boolean)
  }
  catch {
    return null
  }
  if (segments.some(segment =>
    /[<>:"\\|?*]/.test(segment)
    || [...segment].some(character => character.charCodeAt(0) < 32)
    || /[. ]$/.test(segment)
    || windowsDevice.test(segment)))
    return null

  const base = segments.join('/')
  const candidates = base ? [base, `${base}/index.html`, `${base}.html`] : ['index.html']
  for (const candidate of candidates) {
    try {
      const file = realpathSync(resolve(root, candidate))
      if (isWithin(root, file) && statSync(file).isFile())
        return file
    }
    catch {
      // A missing candidate can still match a prerendered route.
    }
  }
  return null
}
