/**
 * Telling a refusal apart from a bad banner.
 *
 * Both arrive as the same `failed` event with an opaque string, but they call for
 * opposite behaviour: a refused app must stop trying for the rest of the session,
 * while a rejected attachment must not silence the next song. Every string here
 * is one a real host produced — `UNErrorDomain error 1` is the one macOS emits
 * for `UNErrorCodeNotificationsNotAllowed`.
 */

import { describe, expect, it } from 'vitest'
import { isPermissionDenial } from '../../packages/notify/src/error'

describe('permission denial', () => {
  it('recognises the macOS refusal', () => {
    expect(isPermissionDenial('The operation couldn’t be completed. (UNErrorDomain error 1.)')).toBe(true)
  })

  it('recognises a refusal without the surrounding sentence', () => {
    expect(isPermissionDenial('UNErrorDomain error 1')).toBe(true)
  })

  it('does not read a different macOS error as a refusal', () => {
    // Another `UNErrorCode` in the same domain is about one payload, not about
    // the app: posting is still allowed.
    expect(isPermissionDenial('The operation couldn’t be completed. (UNErrorDomain error 100.)')).toBe(false)
    // A code that merely starts with 1 must not match either.
    expect(isPermissionDenial('UNErrorDomain error 10')).toBe(false)
  })

  it('recognises a refused Windows toast', () => {
    expect(isPermissionDenial('Notifications are disabled for this app')).toBe(true)
    expect(isPermissionDenial('notification is not allowed')).toBe(true)
  })

  it('treats an unrecognised message as a per-banner failure', () => {
    // The safe default: the next song gets its own attempt, because a host that
    // changes its wording must not cost the session every later banner.
    expect(isPermissionDenial('could not decode image')).toBe(false)
    expect(isPermissionDenial('')).toBe(false)
  })

  it('survives a failure that is not a string', () => {
    expect(isPermissionDenial(undefined)).toBe(false)
    expect(isPermissionDenial(new Error('boom'))).toBe(false)
  })
})
