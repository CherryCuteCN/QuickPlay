import { ipcRenderer } from 'electron'
import type { CatalogLookup, SearchPage, SearchRequest } from '../../../shared/search.js'
import { SEARCH_CATALOG, SEARCH_COMPOSING, SEARCH_DISMISS, SEARCH_QUERY, SEARCH_RESET, SEARCH_RESIZE, SEARCH_SHOWN } from './contract.js'

export function installSearchPreload(): {
  query: (request: SearchRequest) => Promise<SearchPage>
  catalog: CatalogLookup
  dismiss: () => void
  resize: (height: number) => void
  setComposing: (active: boolean) => void
  onShown: (listener: () => void) => () => void
  onReset: (listener: () => void) => () => void
} {
  return {
    query(request: SearchRequest): Promise<SearchPage> {
      return ipcRenderer.invoke(SEARCH_QUERY, request)
    },
    catalog: (provider, request) => ipcRenderer.invoke(SEARCH_CATALOG, provider, request),
    dismiss(): void {
      ipcRenderer.send(SEARCH_DISMISS)
    },
    resize(height: number): void {
      ipcRenderer.send(SEARCH_RESIZE, height)
    },
    setComposing(active: boolean): void {
      ipcRenderer.send(SEARCH_COMPOSING, active)
    },
    onShown(listener: () => void): () => void {
      const wrapped = () => {
        listener()
      }
      ipcRenderer.on(SEARCH_SHOWN, wrapped)
      return () => {
        ipcRenderer.removeListener(SEARCH_SHOWN, wrapped)
      }
    },
    onReset(listener: () => void): () => void {
      const wrapped = () => {
        listener()
      }
      ipcRenderer.on(SEARCH_RESET, wrapped)
      return () => {
        ipcRenderer.removeListener(SEARCH_RESET, wrapped)
      }
    },
  }
}
