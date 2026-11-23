import { ipcRenderer } from 'electron'
import type { ShortcutId, ShortcutState, ShortcutWriteResult } from '../../../shared/shortcuts.js'
import { SHORTCUTS_LIST, SHORTCUTS_RESET, SHORTCUTS_SET, SHORTCUTS_SUSPEND } from './contract.js'

export function installShortcutsPreload(): {
  list: () => Promise<ShortcutState>
  set: (id: ShortcutId, accelerator: string | null) => Promise<ShortcutWriteResult>
  reset: (id?: ShortcutId) => Promise<ShortcutState>
  suspend: (paused: boolean) => Promise<void>
} {
  return {
    list(): Promise<ShortcutState> {
      return ipcRenderer.invoke(SHORTCUTS_LIST)
    },
    set(id: ShortcutId, accelerator: string | null): Promise<ShortcutWriteResult> {
      return ipcRenderer.invoke(SHORTCUTS_SET, id, accelerator)
    },
    reset(id?: ShortcutId): Promise<ShortcutState> {
      return ipcRenderer.invoke(SHORTCUTS_RESET, id)
    },
    suspend(paused: boolean): Promise<void> {
      return ipcRenderer.invoke(SHORTCUTS_SUSPEND, paused)
    },
  }
}
