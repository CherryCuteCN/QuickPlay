import { ipcRenderer } from 'electron'
import type { UpdateState } from '@quickplay/updater'
import {
  UPDATE_CHECK,
  UPDATE_INSTALL,
  UPDATE_MIRROR,
  UPDATE_READ,
  UPDATE_STATE,
  type UpdaterBridge,
} from './contract.js'

export function installUpdaterPreload(): UpdaterBridge {
  return {
    read: () => ipcRenderer.invoke(UPDATE_READ),
    check: () => ipcRenderer.invoke(UPDATE_CHECK),
    install: () => ipcRenderer.invoke(UPDATE_INSTALL),
    setMirror: enabled => ipcRenderer.invoke(UPDATE_MIRROR, enabled),
    onState(listener) {
      const receive = (_event: Electron.IpcRendererEvent, state: UpdateState) => listener(state)
      ipcRenderer.on(UPDATE_STATE, receive)
      return () => ipcRenderer.removeListener(UPDATE_STATE, receive)
    },
  }
}
