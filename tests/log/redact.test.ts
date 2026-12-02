/**
 * Redaction is the reason this package exists.
 *
 * Every case below is a real shape that reached a log file in this app or its
 * provider: a QQ session key, a cookie header, a signed stream url, a base64
 * blob, an account id, a home directory. A regression here leaks a login token
 * into a bug report, so the tests assert on the *absence* of the value as much
 * as on the presence of the marker.
 */

import { describe, expect, it } from 'vitest'
import { isSecretKey, REDACTED, redactText, redactValue } from '../../packages/log/src/redact'

describe('redactText', () => {
  it('drops a cookie header whole', () => {
    const line = 'cookie: uin=12345678; qm_keyst=ABCDEF0123456789; qqmusic_key=XYZ'
    const out = redactText(line)
    expect(out).not.toContain('ABCDEF0123456789')
    expect(out).not.toContain('12345678')
    expect(out).toContain('[redacted]')
  })

  it('drops a bearer token', () => {
    const out = redactText('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig')
    expect(out).not.toContain('eyJhbGciOiJIUzI1NiJ9')
    // The whole header value goes, so no `Bearer` fragment is left to hint at
    // which scheme the credential used.
    expect(out).toBe('Authorization: [redacted]')
  })

  it('drops a bearer token outside a header line', () => {
    const out = redactText('upstream rejected request, sent Bearer abcdef0123456789')
    expect(out).not.toContain('abcdef0123456789')
    expect(out).toMatch(/Bearer \[redacted\]/i)
  })

  it('drops a bare JWT', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk'
    const out = redactText(`token leaked ${jwt} here`)
    expect(out).not.toContain(jwt)
    expect(out).toContain(REDACTED)
  })

  it('redacts the provider credential fields in a query string', () => {
    const out = redactText('https://u.y.qq.com/cgi-bin/musicu.fcg?vkey=ABC123DEF456&songmid=003&uin=98765')
    expect(out).not.toContain('ABC123DEF456')
    expect(out).not.toContain('98765')
    expect(out).toContain('songmid=003')
  })

  it('keeps a quoted value inside its quotes', () => {
    const out = redactText('login { uin: "12345678", ok: true }')
    expect(out).toBe('login { uin: "[redacted]", ok: true }')
  })

  it('redacts an e-mail address', () => {
    const out = redactText('contact someone@example.com for help')
    expect(out).not.toContain('someone@example.com')
    expect(out).toContain(REDACTED)
  })

  it('redacts a mobile number but not a normal number', () => {
    expect(redactText('call 13812345678 now')).not.toContain('13812345678')
    expect(redactText('took 1381234567 ms')).toContain('1381234567')
  })

  it('redacts a home directory but keeps the file name', () => {
    expect(redactText('/Users/gudupao/Library/Application Support/QuickPlay/app.log'))
      .toBe('/Users/[redacted]/Library/Application Support/QuickPlay/app.log')
    expect(redactText('C:\\Users\\gudupao\\AppData\\Roaming\\QuickPlay\\app.log'))
      .toBe('C:\\Users\\[redacted]\\AppData\\Roaming\\QuickPlay\\app.log')
  })

  it('redacts a long base64 blob', () => {
    const blob = 'AbCdEf0123456789AbCdEf0123456789AbCdEf0123456789'
    const out = redactText(`payload ${blob} done`)
    expect(out).not.toContain(blob)
    expect(out).toContain(REDACTED)
  })

  it('leaves an ordinary message alone', () => {
    const line = 'search failed: 504 from upstream after 2 attempts'
    expect(redactText(line)).toBe(line)
  })
})

describe('redactValue', () => {
  it('drops a secret field whatever its value type', () => {
    const value = redactValue({ musickey: 'abcdef', uin: 123456789, safe: 'kept' })
    expect(value).toEqual({ musickey: REDACTED, uin: REDACTED, safe: 'kept' })
  })

  it('walks nested objects and arrays', () => {
    const value = redactValue({ request: { headers: { cookie: 'uin=1; qm_keyst=2' } }, ids: [1, 2] })
    expect(JSON.stringify(value)).not.toContain('qm_keyst=2')
    expect(value).toMatchObject({ ids: [1, 2] })
  })

  it('keeps an Error message and stack but redacts them', () => {
    const error = new Error('GET https://x/y?qm_keyst=SECRET failed')
    const value = redactValue(error) as { name: string, message: string, stack?: string }
    expect(value.name).toBe('Error')
    expect(value.message).not.toContain('SECRET')
    expect(value.stack).toBeDefined()
  })

  it('does not expand a class instance', () => {
    class Stream {
      readonly kind = 'stream'
    }
    expect(redactValue(new Stream())).toBe('[Stream]')
  })

  it('truncates an oversized array and says so', () => {
    const value = redactValue(Array.from({ length: 50 }, (_, index) => index)) as unknown[]
    expect(value).toHaveLength(33)
    expect(String(value[32])).toContain('more')
  })

  it('survives a cycle without throwing', () => {
    const cyclic: Record<string, unknown> = { name: 'loop' }
    cyclic.self = cyclic
    expect(() => redactValue(cyclic)).not.toThrow()
  })
})

describe('isSecretKey', () => {
  it('matches the provider credential names case-insensitively', () => {
    expect(isSecretKey('qm_keyst')).toBe(true)
    expect(isSecretKey('QQMusic_Key')).toBe(true)
    expect(isSecretKey('Authorization')).toBe(true)
  })

  it('does not match an ordinary key', () => {
    expect(isSecretKey('songmid')).toBe(false)
    expect(isSecretKey('message')).toBe(false)
  })
})
