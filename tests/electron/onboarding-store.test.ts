import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { systemDisplayLocale } from '../../app/utils/i18n'
import { onboardingStore } from '../../electron/modules/onboarding/store'

describe('first-run state', () => {
  let profile: string

  beforeEach(() => {
    profile = mkdtempSync(join(tmpdir(), 'quickplay-onboarding-'))
  })

  afterEach(() => {
    rmSync(profile, { recursive: true, force: true })
  })

  it('returns to setup after a restart without replaying the intro', () => {
    const fresh = onboardingStore(profile)
    expect(fresh.pending()).toBe(true)
    expect(fresh.claimIntro()).toBe(true)
    const resumed = onboardingStore(profile)
    expect(resumed.pending()).toBe(true)
    expect(resumed.hasIntro()).toBe(false)
    expect(resumed.claimIntro()).toBe(false)
    resumed.finish()
    expect(onboardingStore(profile).pending()).toBe(false)
  })

  it('keeps setup pending if the first launch ended before the intro', () => {
    expect(onboardingStore(profile).pending()).toBe(true)
    mkdirSync(join(profile, 'logs'))
    writeFileSync(join(profile, 'logs/quickplay.log'), '')
    const resumed = onboardingStore(profile)
    expect(resumed.pending()).toBe(true)
    expect(resumed.hasIntro()).toBe(true)
  })

  it('recognizes an existing installation before writing a first-run marker', () => {
    mkdirSync(join(profile, 'logs'))
    writeFileSync(join(profile, 'logs/quickplay.log'), '')
    expect(onboardingStore(profile).pending()).toBe(false)
  })
})

describe('setup language', () => {
  it('uses the first supported system preference and falls back to English', () => {
    expect(systemDisplayLocale(['fr-FR', 'zh-Hans-CN', 'en-US'])).toBe('zh-CN')
    expect(systemDisplayLocale(['en-GB', 'zh-CN'])).toBe('en')
    expect(systemDisplayLocale(['ja-JP'])).toBe('en')
  })
})
