import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

type SetupState = 'new' | 'intro-played' | 'complete'

export function onboardingStore(profile: string) {
  const path = join(profile, 'onboarding')
  let state: SetupState

  function save(next: SetupState): void {
    mkdirSync(profile, { recursive: true })
    const pending = `${path}.tmp`
    writeFileSync(pending, next)
    renameSync(pending, path)
    state = next
  }

  if (existsSync(path)) {
    const saved = readFileSync(path, 'utf8')
    state = saved === 'complete' || saved === 'intro-played' ? saved : 'new'
  }
  else {
    // Older builds already create the launch log before opening any windows.
    const existing = ['logs/quickplay.log', 'window-chrome.json', 'qqmusic-auth.json', 'shortcuts.json', 'play-journal.json']
      .some(file => existsSync(join(profile, file)))
    save(existing ? 'complete' : 'new')
  }

  return {
    pending: () => state !== 'complete',
    hasIntro: () => state === 'new',
    claimIntro() {
      if (state !== 'new')
        return false
      save('intro-played')
      return true
    },
    finish: () => save('complete'),
  }
}
