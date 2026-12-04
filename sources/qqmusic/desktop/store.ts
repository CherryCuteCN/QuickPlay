import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fetchQQMusicNickname } from '../auth'
import { QQMusicClient } from '../client'
import { deserializeCredential, serializeCredential, type QQMusicCredential } from '../credential'
import { FREE_SUBSCRIPTION } from '../../../packages/providers/src/music/account'
import type { ProviderAuthStatus, ProviderStorageHost } from '../../../packages/providers/src/desktop/contract'
import { createSingleFlight } from './single-flight'

const AUTH_FILE = 'qqmusic-auth.json'
const MAX_AUTH_FILE_CHARS = 65_536

interface SavedLogin {
  credential: QQMusicCredential
  nickname: string | null
  /** Epoch ms the nickname was last confirmed upstream; absent on old files. */
  nicknameAt?: number
}

/**
 * How long a stored nickname is trusted before it is re-read.
 *
 * A display name changes rarely, but it does change — and the row would show the
 * old one forever, because the saved value used to win unconditionally. A day is
 * short enough to notice a rename and long enough that opening settings does not
 * cost a profile request every time.
 */
const NICKNAME_TTL_MS = 24 * 60 * 60_000

export function cleanNickname(value: unknown): string | null {
  if (typeof value !== 'string')
    return null
  const cleaned = value.replace(/\p{Cc}/gu, '').trim()
  if (!cleaned)
    return null
  return cleaned.slice(0, 64)
}

export function createQQMusicStore(host: ProviderStorageHost) {
  let loaded = false
  let saved: SavedLogin | null = null
  let accountGeneration = 0

  function authPath(): string {
    return join(host.userDataPath(), AUTH_FILE)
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
        if (!host.encryptionAvailable())
          return null
        json = host.decrypt(bytes)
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

    const body = secret as { credential?: unknown, nickname?: unknown, nicknameAt?: unknown }
    const credential = deserializeCredential(body.credential)
    if (!credential)
      return null
    saved = {
      credential,
      nickname: cleanNickname(body.nickname),
      nicknameAt: typeof body.nicknameAt === 'number' ? body.nicknameAt : undefined,
    }
    return saved
  }

  function writeSaved(credential: QQMusicCredential, nickname: string | null): void {
    persistLogin(credential, nickname)
    resetStatus()
  }

  function persistLogin(credential: QQMusicCredential, nickname: string | null): void {
    const nicknameAt = Date.now()
    const secret = JSON.stringify({
      credential: serializeCredential(credential),
      nickname,
      nicknameAt,
    })
    const encrypted = host.encryptionAvailable()
    const payload = encrypted
      ? host.encrypt(secret).toString('base64')
      : Buffer.from(secret, 'utf8').toString('base64')
    const file = authPath()
    mkdirSync(dirname(file), { recursive: true })
    const staging = mkdtempSync(`${file}.`)
    const tmp = join(staging, AUTH_FILE)
    try {
      writeFileSync(tmp, JSON.stringify({ version: 1, encrypted, payload }), { mode: 0o600, flag: 'wx' })
      renameSync(tmp, file)
    }
    finally {
      try {
        rmSync(staging, { recursive: true, force: true })
      }
      catch {
        // A cleanup failure must not invalidate a credential already committed.
      }
    }
    saved = { credential, nickname, nicknameAt }
    loaded = true
  }

  function clearSaved(): void {
    rmSync(authPath(), { force: true })
    saved = null
    loaded = true
    resetStatus()
  }

  function resetStatus(): void {
    accountGeneration += 1
    client = null
    status = null
    statusFlight.reset()
  }

  /**
   * The one client the status path uses.
   *
   * It has to be a single instance: `QQMusicClient` caches the account lookup for
   * a generous window, and constructing a new client per call — which an earlier
   * version did — made that cache dead weight, so every settings visit paid for
   * two upstream requests.
   */
  let client: QQMusicClient | null = null

  function statusClient(credential: QQMusicCredential): QQMusicClient {
    if (!client)
      client = new QQMusicClient({ credential })
    else
      client.setCredential(credential)
    return client
  }

  /**
   * The last answer, so the settings row can paint immediately.
   *
   * Without it the page showed nothing until two network round trips finished.
   * Entering the page always re-asks upstream, so this only fills the gap while
   * that runs: a stale-but-painted row beats a blank one, and it is replaced within
   * the same second.
   */
  let status: ProviderAuthStatus | null = null

  /**
   * The display name, re-read once it is older than {@link NICKNAME_TTL_MS}.
   *
   * It used to short-circuit on any saved value, so a rename never reached the row.
   * A profile lookup that fails falls back to the stored name: showing a slightly
   * old name beats showing none.
   *
   * Files written before `nicknameAt` existed have a stored name but no timestamp.
   * Those are treated as fresh and stamped, rather than re-fetched: the name was
   * captured at sign-in, and re-reading it on every refresh tick for every existing
   * user is exactly the cost this TTL exists to avoid.
   */
  async function lookupNickname(credential: QQMusicCredential): Promise<string | null> {
    try {
      return cleanNickname(await fetchQQMusicNickname(credential))
    }
    catch {
      return null
    }
  }

  /**
   * The lookup currently in flight, if any.
   *
   * Two callers can ask at almost the same moment: the settings pages each refresh
   * on mount, and switching between them tears one down and mounts the other, so a
   * listener clicking through the sidebar fires a burst of asks for the same
   * account. Sharing one in-flight lookup turns that burst into a single pair of
   * upstream requests — the result is identical for everyone waiting, and it also
   * means no second response can arrive late and overwrite a newer one.
   */
  const statusFlight = createSingleFlight<ProviderAuthStatus>()

  /**
   * Public account status: who is signed in, which plan they hold, when it ends
   * and whether it renews.
   *
   * The plan is reported because the quality menu is built from it — the settings
   * page shows "VIP" beside the account, and the capsule can explain a locked
   * tier without asking again. The end date and renewal flag are reported because
   * "am I still subscribed, and will it charge me again" is the other half of the
   * account row, and both live in the same upstream payload. A lookup that fails
   * degrades to `free` (with both extras unknown) instead of failing the status
   * call.
   *
   * Always a trip upstream: this backs the settings row, whose only two triggers
   * are entering the page and pressing refresh, and both mean "ask now". Playback
   * reads the plan through the catalog layer instead, where the client's cache is
   * exactly what it wants.
   */
  function publicStatus(): Promise<ProviderAuthStatus> {
    return statusFlight.run(loadStatus)
  }

  async function loadStatus(): Promise<ProviderAuthStatus> {
    const generation = accountGeneration
    const login = readSaved()
    if (!login) {
      status = null
      return { signedIn: false, nickname: null, ...FREE_SUBSCRIPTION }
    }
    const needsNickname = !login.nickname
      || (login.nicknameAt !== undefined && Date.now() - login.nicknameAt >= NICKNAME_TTL_MS)
    const refreshedNickname = needsNickname ? await lookupNickname(login.credential) : null
    if (generation !== accountGeneration)
      return status ?? { signedIn: false, nickname: null, ...FREE_SUBSCRIPTION }
    const nickname = refreshedNickname ?? login.nickname
    if (refreshedNickname || (nickname && login.nicknameAt === undefined))
      persistLogin(login.credential, nickname)
    const subscription = await statusClient(login.credential).getAccount(true)
    if (generation !== accountGeneration)
      return status ?? { signedIn: false, nickname: null, ...FREE_SUBSCRIPTION }
    status = { signedIn: true, nickname, ...subscription }
    return status
  }

  /**
   * The last answer without touching the network, or `null` before the first one.
   *
   * Lets the settings row render instantly on open and then update in place; a
   * blank row that fills in two seconds later is the thing this avoids.
   */
  function cachedStatus(): ProviderAuthStatus | null {
    return status
  }

  /** The saved credential, for host code that has to call upstream itself. */
  function savedCredential(): QQMusicCredential | null {
    return readSaved()?.credential ?? null
  }

  return { cachedStatus, clearSaved, lookupNickname, publicStatus, savedCredential, writeSaved }
}
