import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { QQMusicCredential } from '@quickplay/providers'
import { cancelLogin, pollLogin, startLogin } from '../../electron/modules/providers/qqmusic/session'
import { cachedStatus, clearSaved, publicStatus, savedCredential, writeSaved } from '../../electron/modules/providers/qqmusic/store'

const mocks = vi.hoisted(() => ({
  nickname: vi.fn(),
  account: vi.fn(),
  check: vi.fn(),
}))

let profile: string

vi.mock('electron', () => ({
  app: { getPath: () => profile },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('@quickplay/providers', async (importOriginal) => ({
  ...await importOriginal<typeof import('@quickplay/providers')>(),
  fetchQQMusicNickname: mocks.nickname,
  QQMusicClient: class {
    getAccount = mocks.account
  },
  QQMusicQrLogin: class {
    check = mocks.check
    close() {}
    async getQrCode() {
      return { imageBase64: 'image', mimeType: 'image/png' }
    }
  },
}))

const credential: QQMusicCredential = { uin: '123', musickey: 'test-token' }

function pendingNickname() {
  let resolve!: (value: string) => void
  mocks.nickname.mockReturnValue(new Promise<string>(complete => { resolve = complete }))
  return resolve
}

beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(), 'quickplay-account-'))
  clearSaved()
})

afterEach(() => {
  cancelLogin()
  rmSync(profile, { recursive: true, force: true })
})

it('keeps credentials cleared when a profile lookup finishes after sign-out', async () => {
  writeSaved(credential, null)
  const complete = pendingNickname()
  const refresh = publicStatus()
  expect(mocks.nickname).toHaveBeenCalledWith(credential)

  clearSaved()
  complete('Previous account')

  await expect(refresh).resolves.toMatchObject({ signedIn: false, nickname: null })
  expect(mocks.account).not.toHaveBeenCalled()
  expect(cachedStatus()).toBeNull()
  expect(savedCredential()).toBeNull()
  expect(existsSync(join(profile, 'qqmusic-auth.json'))).toBe(false)
})

it('does not save a completed QR login after cancellation during its nickname lookup', async () => {
  const complete = pendingNickname()
  mocks.check.mockResolvedValueOnce({ event: 'done', credential })
  await startLogin()
  const poll = pollLogin()
  await Promise.resolve()
  expect(mocks.nickname).toHaveBeenCalledWith(credential)

  cancelLogin()
  complete('Cancelled account')

  await expect(poll).resolves.toEqual({ event: 'expired', nickname: null })
  expect(savedCredential()).toBeNull()
})
