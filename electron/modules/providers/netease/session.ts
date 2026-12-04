import { app, safeStorage } from 'electron'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FREE_SUBSCRIPTION } from '@quickplay/providers'
import { createNeteaseLogin, createNeteaseMusicSource, createNeteaseRequest, getNeteaseProfile, hasNeteaseSession, type NeteaseProfile } from '@quickplay/providers/netease'
import { toDataURL } from 'qrcode'

const PROFILE_TTL = 60_000
const guest = { signedIn: false, nickname: null, ...FREE_SUBSCRIPTION }

let cookie: string | undefined
let cached: NeteaseProfile | null = null
let checkedAt = 0
let inFlight: Promise<NeteaseProfile | null> | null = null
let revision = 0
type QRLogin = ReturnType<typeof createNeteaseLogin>
let pendingLogin: QRLogin | null = null
let polling: ReturnType<typeof poll> | null = null

function path(): string {
  return join(app.getPath('userData'), 'netease.session')
}

function canPersist(): boolean {
  return safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
}

function savedCookie(): string {
  if (cookie !== undefined)
    return cookie
  cookie = ''
  try {
    if (canPersist()) {
      const saved = safeStorage.decryptString(readFileSync(path()))
      if (hasNeteaseSession(saved))
        cookie = saved
    }
  }
  catch {
    // A missing or unreadable session starts signed out.
  }
  return cookie
}

function save(session: string, profile: NeteaseProfile | null): void {
  const file = path()
  if (session && canPersist()) {
    const tmp = `${file}.tmp`
    try {
      writeFileSync(tmp, safeStorage.encryptString(session), { mode: 0o600 })
      renameSync(tmp, file)
    }
    finally {
      rmSync(tmp, { force: true })
    }
  }
  else if (!session) {
    rmSync(file, { force: true })
  }
  revision += 1
  inFlight = null
  cookie = session
  cached = profile
  checkedAt = Date.now()
}

async function profile(force = false): Promise<NeteaseProfile | null> {
  const session = savedCookie()
  if (!session)
    return null
  if (!force && cached && Date.now() - checkedAt < PROFILE_TTL)
    return cached
  if (inFlight)
    return inFlight

  const generation = revision
  const pending = getNeteaseProfile(createNeteaseRequest(fetch, () => session)).then((result) => {
    if (generation !== revision)
      return cached
    if (!result) {
      save('', null)
      return null
    }
    cached = result
    checkedAt = Date.now()
    return result
  })
  inFlight = pending
  try {
    return await pending
  }
  finally {
    if (inFlight === pending)
      inFlight = null
  }
}

export const neteaseSource = createNeteaseMusicSource({ cookie: savedCookie, profile })

function publicStatus(value: NeteaseProfile | null) {
  return value ? { signedIn: true, nickname: value.nickname, ...value.subscription } : guest
}

export function neteaseCachedStatus() {
  return cached ? publicStatus(cached) : null
}

export async function neteaseStatus() {
  return publicStatus(await profile(true))
}

export async function startNeteaseLogin() {
  cancelNeteaseLogin()
  const login = createNeteaseLogin()
  pendingLogin = login
  try {
    const url = await login.start()
    const qr = await toDataURL(url, { width: 240, margin: 2 })
    if (pendingLogin !== login)
      throw new Error('NetEase Music login was cancelled')
    return { imageBase64: qr.slice(qr.indexOf(',') + 1), mimeType: 'image/png' as const }
  }
  catch (error) {
    if (pendingLogin === login)
      cancelNeteaseLogin()
    throw error
  }
}

async function poll(login: QRLogin) {
  const result = await login.poll()
  if (pendingLogin !== login)
    return { event: 'expired', nickname: null } as const
  if (result.event === 'expired' || result.event === 'verification')
    cancelNeteaseLogin()
  if (result.event !== 'done')
    return { event: result.event, nickname: null } as const

  const listener = await getNeteaseProfile(createNeteaseRequest(fetch, () => result.cookie))
  if (pendingLogin !== login)
    return { event: 'expired', nickname: null } as const
  if (!listener)
    throw new Error('NetEase Music could not confirm the account')
  save(result.cookie, listener)
  cancelNeteaseLogin()
  return { event: 'done', nickname: listener.nickname } as const
}

export async function pollNeteaseLogin() {
  if (!pendingLogin)
    return { event: 'expired', nickname: null } as const
  const login = pendingLogin
  const flight = polling ??= poll(login).catch((error: unknown) => {
    if (pendingLogin !== login)
      return { event: 'expired', nickname: null } as const
    cancelNeteaseLogin()
    throw error
  })
  try {
    return await flight
  }
  finally {
    if (polling === flight)
      polling = null
  }
}

export function cancelNeteaseLogin(): void {
  pendingLogin?.cancel()
  pendingLogin = null
  polling = null
}

export function revokeNeteaseLogin(): void {
  cancelNeteaseLogin()
  save('', null)
}
