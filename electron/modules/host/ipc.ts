import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { WINDOW_CHROME_READ, WINDOW_CHROME_WRITE } from '../chrome/contract.js'
import { NOTIFY_ENABLED_WRITE, NOTIFY_SETTINGS } from '../notify/contract.js'
import { NETEASE_CACHED_STATUS, NETEASE_CANCEL, NETEASE_POLL, NETEASE_REVOKE, NETEASE_START, NETEASE_STATUS } from '../providers/netease/contract.js'
import { ONBOARDING_FINISH, ONBOARDING_READY, ONBOARDING_REVEAL } from '../onboarding/contract.js'
import {
  QQMUSIC_CACHED_STATUS,
  QQMUSIC_CANCEL,
  QQMUSIC_POLL,
  QQMUSIC_REFRESH_STATUS,
  QQMUSIC_REVOKE,
  QQMUSIC_START,
} from '../providers/qqmusic/contract.js'
import type { DesktopShell } from '../shell/contract.js'
import { SHORTCUTS_LIST, SHORTCUTS_RESET, SHORTCUTS_SET, SHORTCUTS_SUSPEND } from '../shortcuts/contract.js'
import { isRendererUrl } from './url.js'

const rendererContents = new WeakMap<WebContents, DesktopShell>()
const onboardingChannels = new Set([
  ONBOARDING_READY, ONBOARDING_REVEAL, ONBOARDING_FINISH,
  WINDOW_CHROME_READ, WINDOW_CHROME_WRITE,
  QQMUSIC_CACHED_STATUS, QQMUSIC_REFRESH_STATUS, QQMUSIC_START, QQMUSIC_POLL, QQMUSIC_CANCEL, QQMUSIC_REVOKE,
  NETEASE_CACHED_STATUS, NETEASE_STATUS, NETEASE_START, NETEASE_POLL, NETEASE_CANCEL, NETEASE_REVOKE,
  SHORTCUTS_LIST, SHORTCUTS_SET, SHORTCUTS_RESET, SHORTCUTS_SUSPEND,
  NOTIFY_SETTINGS, NOTIFY_ENABLED_WRITE,
])

export function registerRendererContents(contents: WebContents, shell: DesktopShell): void {
  rendererContents.set(contents, shell)
}

function isTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent, channel: string): boolean {
  const frame = event.senderFrame
  const shell = rendererContents.get(event.sender)
  return shell !== undefined
    && (shell !== 'onboarding' || onboardingChannels.has(channel))
    && !event.sender.isDestroyed()
    && frame !== null
    && frame === event.sender.mainFrame
    && isRendererUrl(frame.url)
}

export function handleDesktopRequest<Args extends unknown[]>(
  channel: string,
  listener: (event: IpcMainInvokeEvent, ...args: Args) => unknown,
): void {
  ipcMain.handle(channel, (event, ...args: Args) => {
    if (!isTrustedSender(event, channel))
      throw new Error('Invalid desktop IPC sender')
    return listener(event, ...args)
  })
}

export function onDesktopMessage<Args extends unknown[]>(
  channel: string,
  listener: (event: IpcMainEvent, ...args: Args) => void,
): void {
  ipcMain.on(channel, (event, ...args: Args) => {
    if (isTrustedSender(event, channel))
      listener(event, ...args)
    else
      event.returnValue = null
  })
}
