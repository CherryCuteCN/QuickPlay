import { nativeImage } from 'electron'

// 16x16 (plus @2x) play-triangle glyph for the menu bar / notification-area tray.
// The template variant is black with alpha so macOS recolors it to match the
// appearance; the gray variant is a fixed color for Windows, where template
// images are not recolored.
const TEMPLATE_16 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAVklEQVR4nGNgGGwggYGBwYESAxoYGBj+MzAw7GdgYDCgxAAYns/AwCBAiQEg/B4qTpRB2AyA4fvQMCLbgP9I4YMzoGlqANleoCgQyY5GshMSxUmZ/gAAJtE8y8HmvuMAAAAASUVORK5CYII='
const TEMPLATE_32 = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAmElEQVR4nGNgGAWjAD9wGGgH7GdgYLjPwMAQMJAO+A/FILbBQDoAhuczMDAIDKQDQPg9ULKBHg7B5QAYBqWPhIF0AHL6oEmOIdYBMLyegYFBYSAdAMNUSx/kOgCWUAsG0gHICZXs9EENB1BUkA0LBwxYFAxoIhywbDhgBdGAFcUDVhkNaHU8YA2SAWuSDWijdMCb5aNg+AMAca3s0XNFxi8AAAAASUVORK5CYII='
const COLOR_16 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAYUlEQVR4nGM4ceIsAyWYIs3YDEg4ceKsAyUGNJw4cfb/iRNn9584cdaAEgNgeP6JE2cFKDEAhN9DxbEaRIwBMHwfGkZkG/AfKXwcBsQAsr1AUSCSHY1kJySKkzLFmYlkDACAY5npifhl+AAAAABJRU5ErkJggg=='
const COLOR_32 = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAo0lEQVR4nO3WwQ1AQBCFYSUoQQlKUIISlKAEnShBCa7vMjUoQQnYxCQuZLPBf+DwEomDL/F2djLJMjLox39ADKCiAaNkk2Q1CVj2hOeSBHh6yXISEDJv77s7IKkAT+hHQwKO/Ug6MXcBPINkBQnwRPfjKYAXtSUBx6Ke9uMNwOUg+wQA+wVoCbFjiA0ibBRjlxF6HWMLCbaSoUspvpY/nh+AA1bPbWFnGVlTbwAAAABJRU5ErkJggg=='

function fromBase64(data: string): Electron.NativeImage {
  // createFromDataURL needs a full `data:` URL; a bare base64 payload parses to
  // an empty image, which on macOS leaves no menu bar icon at all.
  return nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
}

export function trayIcon(): Electron.NativeImage {
  const image = fromBase64(process.platform === 'darwin' ? TEMPLATE_16 : COLOR_16)

  // The 2x variant keeps the glyph crisp on Retina displays.
  image.addRepresentation({
    scaleFactor: 2,
    buffer: Buffer.from(process.platform === 'darwin' ? TEMPLATE_32 : COLOR_32, 'base64'),
  })

  if (process.platform === 'darwin')
    image.setTemplateImage(true)

  return image
}
