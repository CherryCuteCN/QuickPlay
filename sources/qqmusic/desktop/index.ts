import type { DesktopProvider, ProviderHost } from '../../../packages/providers/src/desktop/contract'
import { QQMusicClient } from '../client'
import { createQQMusicSource } from '../source'
import { createQQMusicPlayback } from './play'
import { createQQMusicSession } from './session'
import { createQQMusicStore } from './store'
import { readAccountDiagnostic } from './diagnostic'

export function openQQMusicDesktop(host: ProviderHost) {
  const store = createQQMusicStore(host)
  const session = createQQMusicSession(store)
  const search = createQQMusicSource(new QQMusicClient())

  let libraryClient: QQMusicClient | undefined
  let library: ReturnType<typeof createQQMusicSource> | undefined
  let playbackClient: QQMusicClient | undefined
  const playback = createQQMusicPlayback(() => {
    const credential = store.savedCredential()
    if (playbackClient)
      playbackClient.setCredential(credential)
    else
      playbackClient = new QQMusicClient({ credential })
    return playbackClient
  })

  return {
    cachedStatus: store.cachedStatus,
    refreshStatus: store.publicStatus,
    start: session.startLogin,
    poll: session.pollLogin,
    cancel: session.cancelLogin,
    revoke() {
      session.cancelLogin()
      store.clearSaved()
    },
    acceptsTrackId: (value: unknown): value is string => typeof value === 'string' && /^[0-9A-Za-z]{1,128}$/.test(value),
    catalog(scope) {
      if (scope === 'search')
        return search
      const credential = store.savedCredential()
      if (libraryClient)
        libraryClient.setCredential(credential)
      else
        libraryClient = new QQMusicClient({ credential })
      return library ??= createQQMusicSource(libraryClient)
    },
    ...playback,
    accountDiagnostic: () => readAccountDiagnostic(store.savedCredential()),
  } satisfies DesktopProvider
}
