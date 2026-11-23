import { disposeMedia, installMedia } from './main.js'

export { installMedia }

export function installMediaModule(): void {
  installMedia()
}

export function disposeMediaModule(): void {
  disposeMedia()
}
