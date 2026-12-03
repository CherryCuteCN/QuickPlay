import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findPublicFile } from '../../electron/modules/host/public-file'

describe('findPublicFile', () => {
  let workspace: string
  let root: string

  beforeEach(() => {
    workspace = realpathSync(mkdtempSync(join(tmpdir(), 'quickplay-public-')))
    root = join(workspace, 'public')
    mkdirSync(join(root, 'settings'), { recursive: true })
    writeFileSync(join(root, 'settings', 'index.html'), 'settings')
    writeFileSync(join(root, 'logo.png'), 'logo')
    writeFileSync(join(workspace, 'private.json'), 'private')
  })

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true })
  })

  it('resolves static files and generated route indexes', () => {
    expect(findPublicFile(root, '/logo.png')).toBe(join(root, 'logo.png'))
    expect(findPublicFile(root, '/settings/')).toBe(join(root, 'settings', 'index.html'))
  })

  it.each(['/../private.json', '/%2e%2e/private.json', '/..%5cprivate.json', '/logo.png%3a%3a%24DATA', '/NUL.txt', '/logo.png.', '/%zz'])(
    'rejects invalid or nonportable paths (%s)',
    pathname => expect(findPublicFile(root, pathname)).toBeNull(),
  )

  it('rejects links that resolve outside the public directory', () => {
    symlinkSync(workspace, join(root, 'external'), 'junction')
    expect(findPublicFile(root, '/external/private.json')).toBeNull()
  })
})
