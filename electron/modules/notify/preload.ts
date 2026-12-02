import { ipcRenderer } from 'electron'
import type { NotifySettings, NotifyStatus } from '../../../shared/notify.js'
import {
  NOTIFY_ENABLED_WRITE,
  NOTIFY_SETTINGS,
  NOTIFY_STATE,
  NOTIFY_STATUS,
} from './contract.js'

/**
 * The notifications switch, as the settings page sees it.
 *
 * Preferences and status are separate calls on purpose: the switch is the
 * listener's, while `supported` and `denied` are the machine's. Merging them
 * would let a page mistake one for the other — which is exactly the confusion
 * this module exists to end.
 */
export function installNotifyPreload(): {
  settings: () => Promise<NotifySettings>
  status: () => Promise<NotifyStatus>
  setEnabled: (enabled: boolean) => Promise<NotifySettings>
  onState: (listener: (state: { settings: NotifySettings, status: NotifyStatus }) => void) => () => void
} {
  return {
    settings(): Promise<NotifySettings> {
      return ipcRenderer.invoke(NOTIFY_SETTINGS)
    },
    status(): Promise<NotifyStatus> {
      return ipcRenderer.invoke(NOTIFY_STATUS)
    },
    setEnabled(enabled: boolean): Promise<NotifySettings> {
      return ipcRenderer.invoke(NOTIFY_ENABLED_WRITE, enabled)
    },
    onState(listener: (state: { settings: NotifySettings, status: NotifyStatus }) => void): () => void {
      const wrapped = (_event: unknown, value: { settings: NotifySettings, status: NotifyStatus }): void => {
        listener(value)
      }
      ipcRenderer.on(NOTIFY_STATE, wrapped)
      return () => {
        ipcRenderer.removeListener(NOTIFY_STATE, wrapped)
      }
    },
  }
}
