import type { Provider } from './provider'
import { createQQMusicProvider } from './qqmusic'

export const providers: readonly Provider[] = [createQQMusicProvider()]
