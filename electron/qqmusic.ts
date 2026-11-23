/**
 * QQ Music sign-in for the settings window.
 *
 * The renderer cannot call QQ itself: the page CSP only allows `connect-src
 * 'self'`, and the QR endpoints do not send CORS headers. This module owns
 * the QR session and the saved credential. The renderer receives a QR image
 * and a public status (signed in, nickname) — never the session key.
 */

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  deserializeCredential,
  fetchQQMusicNickname,
  QQMusicQrLogin,
  serializeCredential,
  type QQMusicCredential,
  type QQMusicQrEvent,
} from '@quickplay/providers'
import { app, ipcMain, safeStorage } from 'electron'
import {
  QQMUSIC_CANCEL,
  QQMUSIC_POLL,
  QQMUSIC_REVOKE,
  QQMUSIC_START,
  QQMUSIC_STATUS,
} from './shared.js'

const AUTH_FILE = 'qqmusic-auth.json'
const MAX_AUTH_FILE_CHARS = 65_536

export interface QQMusicAuthStatus {
  signedIn: boolean
  nickname: string | null
}

export interface QQMusicPollResult {
  event: QQMusicQrEvent
  nickname: string | null
}

interface SavedLogin {
  credential: QQMusicCredential
  nickname: string | null
}

let installed = false
let loaded = false
let saved: SavedLogin | null = null
let qrLogin: QQMusicQrLogin | null = null
let qrGeneration = 0

function authPath(): string {
  return join(app.getPath('userData'), AUTH_FILE)
}

function cleanNickname(value: unknown): string | null {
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

function writeSaved(credential: QQMusicCredential, nickname: string | null): void {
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

async function nicknameFor(credential: QQMusicCredential, current: string | null): Promise<string | null> {
  if (current)
    return current
  return cleanNickname(await fetchQQMusicNickname(credential))
}

async function publicStatus(): Promise<QQMusicAuthStatus> {
  const login = readSaved()
  if (!login)
    return { signedIn: false, nickname: null }
  const nickname = await nicknameFor(login.credential, login.nickname)
  if (nickname && nickname !== login.nickname)
    writeSaved(login.credential, nickname)
  return { signedIn: true, nickname }
}

async function startLogin(): Promise<{ imageBase64: string, mimeType: 'image/png' }> {
  qrGeneration += 1
  const generation = qrGeneration
  qrLogin?.close()
  const login = new QQMusicQrLogin()
  qrLogin = login
  try {
    const qr = await login.getQrCode()
    if (qrGeneration !== generation || qrLogin !== login) {
      login.close()
      throw new Error('QQ Music login was cancelled')
    }
    return { imageBase64: qr.imageBase64, mimeType: qr.mimeType }
  }
  catch (error) {
    login.close()
    if (qrLogin === login)
      qrLogin = null
    throw error
  }
}

async function pollLogin(): Promise<QQMusicPollResult> {
  const login = qrLogin
  const generation = qrGeneration
  if (!login)
    return { event: 'expired', nickname: null }

  const result = await login.check()
  if (qrGeneration !== generation || qrLogin !== login)
    return { event: 'expired', nickname: null }

  const nickname = result.event === 'done' && result.credential
    ? await nicknameFor(result.credential, cleanNickname(result.nickname))
    : cleanNickname(result.nickname)
  if (result.event === 'done' && result.credential) {
    writeSaved(result.credential, nickname)
    login.close()
    if (qrLogin === login)
      qrLogin = null
    return { event: 'done', nickname }
  }
  return { event: result.event, nickname }
}

function cancelLogin(): void {
  qrGeneration += 1
  qrLogin?.close()
  qrLogin = null
}

function revokeLogin(): void {
  qrGeneration += 1
  qrLogin?.close()
  qrLogin = null
  rmSync(authPath(), { force: true })
  saved = null
  loaded = true
}

export function installQQMusicAuth(): void {
  if (installed)
    return
  installed = true

  ipcMain.handle(QQMUSIC_STATUS, () => publicStatus())
  ipcMain.handle(QQMUSIC_START, () => startLogin())
  ipcMain.handle(QQMUSIC_POLL, () => pollLogin())
  ipcMain.handle(QQMUSIC_CANCEL, () => {
    cancelLogin()
  })
  ipcMain.handle(QQMUSIC_REVOKE, () => {
    revokeLogin()
  })
}
