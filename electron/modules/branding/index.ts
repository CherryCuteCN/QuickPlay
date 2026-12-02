import { nativeImage, nativeTheme } from 'electron'
import {
  APP_ICON_16,
  APP_ICON_DOCK_256,
  TRAY_DARK_16,
  TRAY_DARK_32,
  TRAY_LIGHT_16,
  TRAY_LIGHT_32,
  TRAY_TEMPLATE_16,
  TRAY_TEMPLATE_32,
} from './icons.js'

// Every payload is re-encoded PNG bytes from the single source artwork, so no
// path resolution is involved and development (`electron .`) draws the same
// mark the packaged app does. See scripts/build-app-icons.mjs.

function decode(data: string): Electron.NativeImage {
  // Base64 in, buffer out: `createFromDataURL` needs a full `data:` URL, and a
  // bare payload silently parses to an empty image — on macOS that would leave
  // no menu bar item at all while the Dock icon stays hidden.
  return nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
}

function withRepresentations(one: string, two: string): Electron.NativeImage {
  const image = decode(one)
  // The larger frame keeps the glyph crisp on Retina displays.
  image.addRepresentation({ scaleFactor: 2, buffer: Buffer.from(two, 'base64') })
  return image
}

/**
 * Tray image for the current platform and appearance.
 *
 * macOS menu bar wants a template image: flat black plus alpha, which the OS
 * reverses in dark mode. Windows and Linux never recolour, so the taskbar
 * background decides — white on a dark shell, black on a light one.
 */
export function trayIcon(): Electron.NativeImage {
  if (process.platform === 'darwin') {
    const image = withRepresentations(TRAY_TEMPLATE_16, TRAY_TEMPLATE_32)
    image.setTemplateImage(true)
    return image
  }

  return nativeTheme.shouldUseDarkColors
    ? withRepresentations(TRAY_DARK_16, TRAY_DARK_32)
    : withRepresentations(TRAY_LIGHT_16, TRAY_LIGHT_32)
}

/**
 * Framed colour icon for window-level surfaces.
 *
 * Development runs inside `Electron.app`, so without this the Dock and window
 * switcher would show Electron's own logo instead of ours. The 256px frame is
 * the 1x representation; the OS downsamples for the smaller slots, which lands
 * cleaner than handing it several hand-picked sizes.
 */
export function appIcon(): Electron.NativeImage {
  return decode(APP_ICON_DOCK_256)
}

/** Small framed icon, for 16px-thumbnail surfaces such as `setThumbarButtons`. */
export function appIconSmall(): Electron.NativeImage {
  return decode(APP_ICON_16)
}
