/**
 * The stored notifications preference.
 *
 * The file on disk is readable and writable by hand, so the reader has to survive
 * anything in it. What matters: only a real boolean switches the setting, and a
 * missing or mangled file announces new songs — the behaviour the app had before
 * the switch existed.
 */

import { describe, expect, it } from 'vitest'
import { DEFAULT_NOTIFY_SETTINGS, notifySettings } from '../../shared/notify'

describe('notify settings', () => {
  it('defaults to announcing every new song', () => {
    expect(DEFAULT_NOTIFY_SETTINGS).toEqual({ enabled: true })
  })

  it('reads a saved value', () => {
    expect(notifySettings({ enabled: false })).toEqual({ enabled: false })
    expect(notifySettings({ enabled: true })).toEqual({ enabled: true })
  })

  it('falls back when the file is missing or unusable', () => {
    expect(notifySettings(null)).toEqual(DEFAULT_NOTIFY_SETTINGS)
    expect(notifySettings(undefined)).toEqual(DEFAULT_NOTIFY_SETTINGS)
    expect(notifySettings('nope')).toEqual(DEFAULT_NOTIFY_SETTINGS)
    expect(notifySettings(42)).toEqual(DEFAULT_NOTIFY_SETTINGS)
  })

  it('does not coerce a non-boolean into a choice', () => {
    // A hand-edited `"false"` is a string, and reading it as false would silently
    // disable notifications for someone who meant to enable them.
    expect(notifySettings({ enabled: 'false' })).toEqual(DEFAULT_NOTIFY_SETTINGS)
    expect(notifySettings({ enabled: 0 })).toEqual(DEFAULT_NOTIFY_SETTINGS)
    expect(notifySettings({ enabled: null })).toEqual(DEFAULT_NOTIFY_SETTINGS)
  })

  it('ignores fields it does not know', () => {
    expect(notifySettings({ enabled: false, legacy: 'x' })).toEqual({ enabled: false })
  })
})
