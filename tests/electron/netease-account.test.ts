import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { toDataURL } from 'qrcode'
import { createNeteaseSession } from '../../sources/netease/desktop/session'

const mocks = vi.hoisted(() => ({ profile: vi.fn(), qrPoll: vi.fn() }))
let directory: string

vi.mock('../../sources/netease/source', async (original) => ({
  ...await original<typeof import('../../sources/netease/source')>(),
  createNeteaseLogin: () => ({
    cancel: () => {},
    start: async () => 'https://music.163.com/login?codekey=test',
    poll: mocks.qrPoll,
  }),
  getNeteaseProfile: mocks.profile,
}))

const {
  cancelNeteaseLogin, neteaseCachedStatus, neteaseStatus, pollNeteaseLogin,
  revokeNeteaseLogin, startNeteaseLogin,
} = createNeteaseSession({
  userDataPath: () => directory,
  encryptionAvailable: () => true,
  durableEncryptionAvailable: () => true,
  encrypt: () => Buffer.from('encrypted-session'),
  decrypt: () => 'MUSIC_U=test-session',
  async qrImage(value) {
    const qr = await toDataURL(value, { width: 240, margin: 2 })
    return { imageBase64: qr.slice(qr.indexOf(',') + 1), mimeType: 'image/png' }
  },
})

const listener = {
  id: '42',
  nickname: 'Listener',
  subscription: { membership: 'vip', expiresAt: null, autoRenew: null, renewPeriod: null },
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'quickplay-netease-account-'))
  revokeNeteaseLogin()
  mocks.profile.mockReset()
  mocks.qrPoll.mockReset().mockResolvedValue({ event: 'done', cookie: 'MUSIC_U=test-session' })
})

afterEach(() => {
  cancelNeteaseLogin()
  rmSync(directory, { recursive: true, force: true })
})

it('renders a local PNG, keeps credentials encrypted, and exposes only public account data', async () => {
  const qr = await startNeteaseLogin()
  expect(qr.mimeType).toBe('image/png')
  expect(Buffer.from(qr.imageBase64, 'base64').subarray(1, 4).toString()).toBe('PNG')
  mocks.profile.mockResolvedValueOnce(listener)
  await expect(pollNeteaseLogin()).resolves.toEqual({ event: 'done', nickname: 'Listener' })
  expect(neteaseCachedStatus()).toEqual({ signedIn: true, nickname: 'Listener', ...listener.subscription })
  expect(readFileSync(join(directory, 'netease.session'), 'utf8')).toBe('encrypted-session')

  revokeNeteaseLogin()
  await expect(neteaseStatus()).resolves.toMatchObject({ signedIn: false })
  expect(existsSync(join(directory, 'netease.session'))).toBe(false)
})

it('discards a scan when the user cancels while the account lookup is in flight', async () => {
  let resolve!: (value: typeof listener) => void
  mocks.profile.mockReturnValueOnce(new Promise<typeof listener>(complete => { resolve = complete }))
  await startNeteaseLogin()
  const first = pollNeteaseLogin()
  const second = pollNeteaseLogin()
  await vi.waitFor(() => expect(mocks.profile).toHaveBeenCalledTimes(1))
  cancelNeteaseLogin()
  resolve(listener)
  await expect(Promise.all([first, second])).resolves.toEqual([
    { event: 'expired', nickname: null },
    { event: 'expired', nickname: null },
  ])
  expect(neteaseCachedStatus()).toBeNull()
  expect(existsSync(join(directory, 'netease.session'))).toBe(false)
})

it('ends a challenged QR attempt without saving a session and supports a fresh scan', async () => {
  mocks.qrPoll.mockResolvedValueOnce({ event: 'verification' })
  await startNeteaseLogin()
  await expect(pollNeteaseLogin()).resolves.toEqual({ event: 'verification', nickname: null })
  await expect(pollNeteaseLogin()).resolves.toEqual({ event: 'expired', nickname: null })
  expect(mocks.profile).not.toHaveBeenCalled()
  expect(existsSync(join(directory, 'netease.session'))).toBe(false)

  await startNeteaseLogin()
  mocks.qrPoll.mockResolvedValueOnce({ event: 'scanned' })
  await expect(pollNeteaseLogin()).resolves.toEqual({ event: 'scanned', nickname: null })
  mocks.profile.mockResolvedValueOnce(listener)
  await expect(pollNeteaseLogin()).resolves.toEqual({ event: 'done', nickname: 'Listener' })
  expect(existsSync(join(directory, 'netease.session'))).toBe(true)
})
