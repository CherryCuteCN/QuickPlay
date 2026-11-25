import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  deserializeCredential,
  fetchQQMusicNickname,
  QQMusicClient,
  serializeCredential,
  type Membership,
  type QQMusicCredential,
} from '@quickplay/providers'
import { app, safeStorage } from 'electron'
import type { QQMusicAuthStatus } from './contract.js'

const AUTH_FILE = 'qqmusic-auth.json'
const MAX_AUTH_FILE_CHARS = 65_536

interface SavedLogin {
  credential: QQMusicCredential
  nickname: string | null
}

let loaded = false
let saved: SavedLogin | null = null

function authPath(): string {
  return join(app.getPath('userData'), AUTH_FILE)
}

export function cleanNickname(value: unknown): string | null {
  if (typeof value !== 'string')
    return null
  const cleaned = value.replace(/\p{Cc}/gu, '').trim()
  if (!cleaned)
    return null
  return cleaned.slice(0, 64)
}

function readSaved(): SavedLogin | null {
  if (loaded)
    return saved
  loaded = true
  saved = null

  let raw: string
  try {
    raw = readFileSync(authPath(), 'utf8')
  }
  catch {
    return null
  }
  if (raw.length > MAX_AUTH_FILE_CHARS)
    return null

  let envelope: unknown
  try {
    envelope = JSON.parse(raw)
  }
  catch {
    return null
  }
  if (!envelope || typeof envelope !== 'object')
    return null
  const record = envelope as { version?: unknown, encrypted?: unknown, payload?: unknown }
  if (record.version !== 1 || typeof record.encrypted !== 'boolean' || typeof record.payload !== 'string')
    return null

  let json: string
  try {
    const bytes = Buffer.from(record.payload, 'base64')
    if (record.encrypted) {
      if (!safeStorage.isEncryptionAvailable())
        return null
      json = safeStorage.decryptString(bytes)
    }
    else {
      json = bytes.toString('utf8')
    }
  }
  catch {
    return null
  }

  let secret: unknown
  try {
    secret = JSON.parse(json)
  }
  catch {
    return null
  }
  if (!secret || typeof secret !== 'object')
    return null

  const body = secret as { credential?: unknown, nickname?: unknown }
  const credential = deserializeCredential(body.credential)
  if (!credential)
    return null
  saved = { credential, nickname: cleanNickname(body.nickname) }
  return saved
}

export function writeSaved(credential: QQMusicCredential, nickname: string | null): void {
  const secret = JSON.stringify({
    credential: serializeCredential(credential),
    nickname,
  })
  const encrypted = safeStorage.isEncryptionAvailable()
  const payload = encrypted
    ? safeStorage.encryptString(secret).toString('base64')
    : Buffer.from(secret, 'utf8').toString('base64')
  const file = authPath()
  const tmp = `${file}.${process.pid}.tmp`
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(tmp, JSON.stringify({ version: 1, encrypted, payload }), { mode: 0o600 })
  renameSync(tmp, file)
  saved = { credential, nickname }
  loaded = true
}

export function clearSaved(): void {
  rmSync(authPath(), { force: true })
  saved = null
  loaded = true
}

export async function nicknameFor(credential: QQMusicCredential, current: string | null): Promise<string | null> {
  if (current)
    return current
  return cleanNickname(await fetchQQMusicNickname(credential))
}

/**
 * Public account status: who is signed in and which plan they hold.
 *
 * The plan is reported because the quality menu is built from it — the settings
 * page shows "VIP" beside the account, and the capsule can explain a locked
 * tier without asking again. A plan lookup that fails degrades to `free`
 * instead of failing the status call.
 */
export async function publicStatus(): Promise<QQMusicAuthStatus> {
  const login = readSaved()
  if (!login)
    return { signedIn: false, nickname: null, membership: 'free' }
  const nickname = await nicknameFor(login.credential, login.nickname)
  if (nickname && nickname !== login.nickname)
    writeSaved(login.credential, nickname)
  const membership = await membershipOf(login.credential)
  return { signedIn: true, nickname, membership }
}

/** Reads the saved credential's plan without caching it across accounts. */
async function membershipOf(credential: QQMusicCredential): Promise<Membership> {
  try {
    return await new QQMusicClient({ credential }).getMembership()
  }
  catch {
    return 'free'
  }
}

/** The saved credential, for host code that has to call upstream itself. */
export function savedCredential(): QQMusicCredential | null {
  return readSaved()?.credential ?? null
}
