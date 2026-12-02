import { ipcRenderer } from 'electron'
import type {
  LibraryPage,
  LibraryPageRequest,
  LibraryPlaylistDetail,
  LibraryProviderId,
  LibrarySettings,
  LibraryView,
} from '../../../shared/library.js'
import {
  LIBRARY_HIDDEN,
  LIBRARY_HIDE,
  LIBRARY_PAGE,
  LIBRARY_PLAYLIST,
  LIBRARY_PROVIDER_WRITE,
  LIBRARY_READY,
  LIBRARY_SETTINGS,
  LIBRARY_SHOWN,
  LIBRARY_SIDE_WRITE,
  LIBRARY_STATE,
  LIBRARY_TOGGLE,
  LIBRARY_VIEW_WRITE,
} from './contract.js'

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const wrapped = (_event: unknown, value: T): void => {
    listener(value)
  }
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.removeListener(channel, wrapped)
  }
}

function subscribeVoid(channel: string, listener: () => void): () => void {
  const wrapped = (): void => {
    listener()
  }
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.removeListener(channel, wrapped)
  }
}

export function installLibraryPreload(): {
  page: (request: LibraryPageRequest) => Promise<LibraryPage | null>
  playlist: (provider: string, id: string, page?: number) => Promise<LibraryPlaylistDetail | null>
  settings: () => Promise<LibrarySettings>
  setSide: (side: LibrarySettings['side']) => Promise<LibrarySettings>
  setProvider: (provider: LibraryProviderId) => Promise<LibrarySettings>
  /** Records where the sheet was left off; returns the stored answer. */
  setView: (view: LibraryView) => Promise<LibraryView>
  toggle: () => void
  hide: () => void
  ready: () => void
  onShown: (listener: () => void) => () => void
  onHidden: (listener: () => void) => () => void
  onState: (listener: (settings: LibrarySettings) => void) => () => void
} {
  return {
    page(request: LibraryPageRequest): Promise<LibraryPage | null> {
      return ipcRenderer.invoke(LIBRARY_PAGE, request)
    },
    playlist(provider: string, id: string, page = 1): Promise<LibraryPlaylistDetail | null> {
      return ipcRenderer.invoke(LIBRARY_PLAYLIST, provider, id, page)
    },
    settings(): Promise<LibrarySettings> {
      return ipcRenderer.invoke(LIBRARY_SETTINGS)
    },
    setSide(side: LibrarySettings['side']): Promise<LibrarySettings> {
      return ipcRenderer.invoke(LIBRARY_SIDE_WRITE, side)
    },
    setProvider(provider: LibraryProviderId): Promise<LibrarySettings> {
      return ipcRenderer.invoke(LIBRARY_PROVIDER_WRITE, provider)
    },
    setView(view: LibraryView): Promise<LibraryView> {
      return ipcRenderer.invoke(LIBRARY_VIEW_WRITE, view)
    },
    toggle(): void {
      ipcRenderer.send(LIBRARY_TOGGLE)
    },
    hide(): void {
      ipcRenderer.send(LIBRARY_HIDE)
    },
    ready(): void {
      ipcRenderer.send(LIBRARY_READY)
    },
    onShown(listener: () => void): () => void {
      return subscribeVoid(LIBRARY_SHOWN, listener)
    },
    onHidden(listener: () => void): () => void {
      return subscribeVoid(LIBRARY_HIDDEN, listener)
    },
    onState(listener: (settings: LibrarySettings) => void): () => void {
      return subscribe<LibrarySettings>(LIBRARY_STATE, listener)
    },
  }
}
