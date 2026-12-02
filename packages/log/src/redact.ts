/**
 * Redaction for anything that reaches the log files.
 *
 * A log line is written on a machine we do not control and is very often pasted
 * into a bug report, so the redaction is a whitelist of shapes rather than a
 * blacklist of secrets: a session key, a request cookie, a signed stream url, an
 * account id, an e-mail or a home directory must all survive only as a marker.
 *
 * The rules are deliberately over-eager. Losing a few characters of a genuine
 * message is cheap; leaking a login token is not.
 */

/** Markers the redacted text carries instead of the original value. */
export const REDACTED = '[redacted]'

/**
 * Field names whose value is always replaced, matched case-insensitively.
 *
 * These cover the credential model of the music provider (`qm_keyst`,
 * `qqmusic_key`, `musickey`, `vkey`), the HTTP auth headers, and the generic
 * shapes a future integration would use.
 */
const SECRET_KEYS = [
  'authorization',
  'cookie',
  'set-cookie',
  'password',
  'passwd',
  'secret',
  'client[_-]?secret',
  'api[_-]?key',
  'apikey',
  'access[_-]?token',
  'refresh[_-]?token',
  'refreshtoken',
  'id[_-]?token',
  'session',
  'session[_-]?id',
  'sessionkey',
  'token',
  'ticket',
  'musickey',
  'qm_keyst',
  'qqmusic_key',
  'qqmusic_uin',
  'vkey',
  'authst',
  'p_skey',
  'skey',
  'uin',
  'uid',
  'openid',
  'unionid',
] as const

const SECRET_KEY_PATTERN = SECRET_KEYS.join('|')

/**
 * A `key=value` / `key: value` pair for a secret field.
 *
 * The value stops at the usual delimiters (`&`, whitespace, `,`, `;`, `}`), and
 * a quoted value is consumed whole so a message like `uin="1234"` does not leave
 * the closing quote behind. Quotes are put back around the marker, so a redacted
 * message still parses as whatever it originally was.
 */
const SECRET_PAIR = new RegExp(
  `(${SECRET_KEY_PATTERN})(\\s*[=:]\\s*)("[^"]*"|'[^']*'|[^&\\s,;)}]+)`,
  'gi',
)

/** `Bearer abc.def`, `Basic dXNlcjpwYXNz` in free text, outside a header line. */
const AUTH_SCHEME = /\b(bearer|basic|digest)\s+[^\s,;]{6,}/gi

/**
 * A whole header value, up to the end of its line.
 *
 * Cookie and authorization headers carry several credentials at once, so the
 * pair rule below would shred them into a chain of half-redacted fragments. The
 * whole value goes instead.
 */
const AUTH_HEADER = /\b(cookie|set-cookie|authorization|proxy-authorization)\b(\s*:\s*)[^\n\r]*/gi

/** A three-part JWT — always a credential, never useful in a log. */
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g

/** E-mail addresses. */
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g

/** A Chinese mainland mobile number. */
const CN_MOBILE = /(?<![0-9])1[3-9]\d{9}(?![0-9])/g

/** A long base64 / hex blob: an encoded credential or a signed payload. */
const BLOB = /(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{40,}={0,2}(?![A-Za-z0-9+/=])/g

/** A home directory, which names the person using the machine. */
const HOME_UNIX = /(\/(?:Users|home)\/)[^/\s'"]+/g
const HOME_WINDOWS = /([A-Za-z]:\\Users\\)[^\\\s'"]+/gi

/**
 * Replaces every credential-shaped fragment in one string.
 *
 * Applied to a whole log message, so the caller never has to know which part of
 * it is sensitive.
 */
export function redactText(input: string): string {
  let text = input
  // Headers first: their value would otherwise be shredded by the pair rule into
  // a chain of half-redacted cookies, and the scheme rule would leave a bare
  // `Bearer` behind.
  text = text.replace(AUTH_HEADER, `$1$2${REDACTED}`)
  text = text.replace(AUTH_SCHEME, (_match, scheme: string) => `${scheme} ${REDACTED}`)
  text = text.replace(JWT, REDACTED)
  // A quoted value keeps its quotes, so removing the token does not leave a
  // fragment like `uin: ,` that reads as malformed rather than redacted.
  text = text.replace(SECRET_PAIR, (_match, key: string, separator: string, raw: string) => {
    const quote = raw.startsWith('"') || raw.startsWith('\'') ? raw[0] : ''
    return `${key}${separator}${quote}${REDACTED}${quote}`
  })
  text = text.replace(EMAIL, REDACTED)
  text = text.replace(CN_MOBILE, REDACTED)
  text = text.replace(HOME_UNIX, `$1${REDACTED}`)
  text = text.replace(HOME_WINDOWS, `$1${REDACTED}`)
  text = text.replace(BLOB, REDACTED)
  return text
}

/** How deep a detail object is unwrapped before it is summarised as JSON tail. */
const MAX_DEPTH = 4
/** How many array entries / object keys one detail keeps. */
const MAX_ITEMS = 32

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null)
    return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * Redacts a structured detail without mutating it.
 *
 * Objects are walked by key so a secret field is dropped even when its value is
 * a number or a nested object; strings go through {@link redactText}; anything
 * exotic (a DOM node, a stream, an Electron handle) is replaced by its type name
 * instead of being expanded into something enormous and unreadable.
 */
export function redactValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined)
    return value
  if (typeof value === 'string')
    return redactText(value)
  if (typeof value === 'number' || typeof value === 'boolean')
    return value
  if (typeof value === 'bigint')
    return value.toString()
  if (typeof value === 'function')
    return '[function]'
  if (typeof value === 'symbol')
    return '[symbol]'
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? '[invalid date]' : value.toISOString()
  if (value instanceof Error) {
    // An Error carries its message and stack, both of which may quote a request.
    const out: Record<string, unknown> = {
      name: redactText(value.name),
      message: redactText(value.message),
    }
    if (value.stack)
      out.stack = redactText(value.stack)
    return out
  }
  if (depth >= MAX_DEPTH)
    return '[deep]'

  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ITEMS).map(item => redactValue(item, depth + 1))
    if (value.length > MAX_ITEMS)
      items.push(`… ${value.length - MAX_ITEMS} more`)
    return items
  }

  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {}
    const keys = Object.keys(value)
    for (const key of keys.slice(0, MAX_ITEMS)) {
      out[redactText(key)] = isSecretKey(key) ? REDACTED : redactValue(value[key], depth + 1)
    }
    if (keys.length > MAX_ITEMS)
      out[`… ${keys.length - MAX_ITEMS} more`] = '(omitted)'
    return out
  }

  // A class instance is named, not expanded: serialising a WebSocket, an
  // Electron `WebContents`, or a native buffer is never worth the noise.
  const name = value.constructor?.name
  return name && name !== 'Object' ? `[${name}]` : '[object]'
}

/** True when a field name must be redacted whatever its value. */
export function isSecretKey(key: string): boolean {
  return new RegExp(`^(${SECRET_KEY_PATTERN})$`, 'i').test(key)
}
