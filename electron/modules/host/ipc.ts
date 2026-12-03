import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { isRendererUrl } from './url.js'

const rendererContents = new WeakSet<WebContents>()

export function registerRendererContents(contents: WebContents): void {
  rendererContents.add(contents)
}

function isTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame
  return rendererContents.has(event.sender)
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
    if (!isTrustedSender(event))
      throw new Error('Invalid desktop IPC sender')
    return listener(event, ...args)
  })
}

export function onDesktopMessage<Args extends unknown[]>(
  channel: string,
  listener: (event: IpcMainEvent, ...args: Args) => void,
): void {
  ipcMain.on(channel, (event, ...args: Args) => {
    if (isTrustedSender(event))
      listener(event, ...args)
    else
      event.returnValue = null
  })
}
