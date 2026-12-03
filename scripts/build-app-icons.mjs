/**
 * Builds the QuickPlay app icon set from the single source artwork.
 *
 * Usage: pnpm icons:build
 *
 * Source of truth: `brand/app-icon-source.png` (transparent canvas with
 * the yellow/orange loop mark). Everything below is derived, so re-running this
 * script after replacing the source regenerates the whole set.
 *
 * What it produces:
 *   build/Icon.icon, icon.icns, icon.ico, icons/*.png electron-builder inputs
 *   build/theme/*                                     inspectable variants
 *   electron/modules/branding/icons.ts                main-process payloads
 *   public/favicon.ico, apple-touch-icon.png          browser shell
 *   public/icons/*                                    theme-aware dev favicons
 *
 * The tray and runtime Dock fallback use the inlined payloads in
 * `electron/modules/branding/icons.ts`, including when running `electron .`.
 *
 * Every output is re-encoded from raw pixels, so source metadata (tEXt chunks,
 * timestamps, EXIF) never reaches the shipped files.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const root = process.cwd()
const SOURCE = path.join(root, 'brand/app-icon-source.png')
const BUILD_DIR = path.join(root, 'build')
const PUBLIC_DIR = path.join(root, 'public')
const WEB_DIR = path.join(PUBLIC_DIR, 'icons')

/** Squircle (superellipse) path with continuous curvature, like the iOS grid. */
function squirclePath(size, inset, exponent = 5) {
  const centre = size / 2
  const radius = centre - inset
  const steps = 720
  const points = []
  for (let i = 0; i < steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2
    const cos = Math.cos(theta)
    const sin = Math.sin(theta)
    const x = Math.sign(cos) * Math.abs(cos) ** (2 / exponent) * radius
    const y = Math.sign(sin) * Math.abs(sin) ** (2 / exponent) * radius
    points.push(`${(centre + x).toFixed(2)},${(centre + y).toFixed(2)}`)
  }
  return `M${points.join('L')}Z`
}

const THEMES = {
  // Light plate: near-white so the mark keeps its own colour on light shells.
  light: { from: '#FFFFFF', to: '#ECECF1', hairline: 'rgba(0,0,0,0.08)' },
  // Dark plate: matches the app's near-black canvas.
  dark: { from: '#232329', to: '#08080B', hairline: 'rgba(255,255,255,0.10)' },
}

/** Renders the framed plate (fill + hairline) as a PNG buffer. */
async function renderPlate(size, plateSize, theme) {
  const { from, to, hairline } = THEMES[theme]
  const inset = (size - plateSize) / 2
  const shape = squirclePath(size, inset)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${from}"/>
        <stop offset="1" stop-color="${to}"/>
      </linearGradient>
    </defs>
    <path d="${shape}" fill="url(#g)"/>
    <path d="${shape}" fill="none" stroke="${hairline}" stroke-width="${Math.max(1, size / 512)}"/>
  </svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}

/** Cuts the artwork to its visible bounds so padding is ours, not the source's. */
async function loadGlyph() {
  const { data, info } = await sharp(SOURCE)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  // Only pixels with meaningful alpha count as content; the source has a wide
  // transparent canvas plus a soft outer glow we do not want to trim on.
  const threshold = 24
  let left = info.width
  let top = info.height
  let right = 0
  let bottom = 0
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if (data[(y * info.width + x) * 4 + 3] < threshold)
        continue
      if (x < left)
        left = x
      if (x > right)
        right = x
      if (y < top)
        top = y
      if (y > bottom)
        bottom = y
    }
  }

  const trimmed = await sharp(SOURCE)
    .ensureAlpha()
    .extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
    .png()
    .toBuffer()

  return { buffer: trimmed, width: right - left + 1, height: bottom - top + 1 }
}

/** Draws the mark centred on a square canvas at the requested width. */
async function placeGlyph(glyph, canvas, glyphWidth) {
  const scaled = await sharp(glyph.buffer)
    .resize({ width: Math.round(glyphWidth), fit: 'inside', kernel: 'lanczos3' })
    .png()
    .toBuffer()
  const meta = await sharp(scaled).metadata()
  return {
    buffer: scaled,
    left: Math.round((canvas - meta.width) / 2),
    top: Math.round((canvas - meta.height) / 2),
  }
}

/** Replaces RGB with a flat colour, keeping the artwork's alpha ramp. */
async function tintToSolid(buffer, colour) {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const [r, g, b] = colour
  for (let i = 0; i < info.width * info.height; i += 1) {
    const offset = i * 4
    data[offset] = r
    data[offset + 1] = g
    data[offset + 2] = b
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()
}

const png = options => ({ compressionLevel: 9, effort: 10, adaptiveFiltering: true, ...options })

async function writeMacIcon(glyph, whiteGlyph, canvas, glyphWidth) {
  const iconDir = path.join(BUILD_DIR, 'Icon.icon')
  const assetsDir = path.join(iconDir, 'Assets')
  await mkdir(assetsDir, { recursive: true })

  const light = await placeGlyph(glyph, canvas, glyphWidth)
  const dark = await placeGlyph({ buffer: whiteGlyph }, canvas, glyphWidth)
  await Promise.all([
    writeFile(path.join(assetsDir, 'Loop.png'), light.buffer),
    writeFile(path.join(assetsDir, 'LoopDark.png'), dark.buffer),
  ])

  // Keep the loop separate from the background so macOS can render Clear
  // and Tinted from the layers.
  const icon = {
    'fill-specializations': [
      { value: { 'automatic-gradient': 'extended-srgb:0.965,0.965,0.980,1' } },
      { appearance: 'dark', value: { 'automatic-gradient': 'extended-srgb:0.075,0.075,0.090,1' } },
    ],
    'groups': [{
      layers: [{
        'name': 'QuickPlay loop',
        'glass': true,
        'image-name-specializations': [
          { value: 'Loop.png' },
          { appearance: 'dark', value: 'LoopDark.png' },
          { appearance: 'tinted', value: 'LoopDark.png' },
        ],
      }],
    }],
    'supported-platforms': { squares: ['macOS'] },
  }
  await writeFile(path.join(iconDir, 'icon.json'), `${JSON.stringify(icon, null, 2)}\n`)
}

/**
 * Encodes a square PNG.
 *
 * Tiny sizes are rendered at 8x and reduced with Mitchell: a direct Lanczos
 * pass to 16px samples the thin ring at the wrong phase and either closes the
 * counter or eats its edges, which is exactly where a menu bar icon lives.
 *
 * Small sizes also use a palette (with dithering) because the file-size win
 * matters for a 16px tray icon and the gradient is downsampled anyway. Larger
 * sizes stay true-colour: quantising the yellow-to-coral ramp to 256 entries
 * bands it.
 */
async function encode(buffer, size, options = {}) {
  const palette = size <= 64
  const supersample = size <= 32 ? 8 : 1
  return sharp(buffer)
    .resize(size * supersample, size * supersample, {
      kernel: supersample > 1 ? 'mitchell' : 'lanczos3',
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .resize(size, size, { kernel: 'mitchell', fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png(png({ palette, dither: palette ? 1 : 0, ...options }))
    .toBuffer()
}

/** Packs PNG frames into an .ico container (Windows accepts PNG-compressed frames). */
function buildIco(frames) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(frames.length, 4)

  const entries = []
  let offset = 6 + frames.length * 16
  for (const frame of frames) {
    const entry = Buffer.alloc(16)
    entry[0] = frame.size >= 256 ? 0 : frame.size
    entry[1] = frame.size >= 256 ? 0 : frame.size
    entry[2] = 0
    entry[3] = 0
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(frame.data.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += frame.data.length
    entries.push(entry)
  }

  return Buffer.concat([header, ...entries, ...frames.map(frame => frame.data)])
}

/**
 * Packs PNG frames into an .icns container.
 *
 * Written by hand instead of shelling out to `iconutil`, which needs a writable
 * temp iconset and the macOS toolchain — this keeps `pnpm icons:build`
 * reproducible on any machine, including sandboxed CI.
 */
function buildIcns(frames) {
  const chunks = frames.map((frame) => {
    const head = Buffer.alloc(8)
    Buffer.from(frame.type, 'ascii').copy(head, 0)
    head.writeUInt32BE(frame.data.length + 8, 4)
    return Buffer.concat([head, frame.data])
  })
  const body = Buffer.concat(chunks)
  const header = Buffer.alloc(8)
  header.write('icns', 0, 4, 'ascii')
  header.writeUInt32BE(body.length + 8, 4)
  return Buffer.concat([header, body])
}

async function main() {
  await mkdir(path.join(BUILD_DIR, 'icons'), { recursive: true })
  await mkdir(WEB_DIR, { recursive: true })
  await mkdir(path.join(root, 'electron/modules/branding'), { recursive: true })

  const glyph = await loadGlyph()

  // One 1024 master per theme (full-bleed plate) and the Apple-padded variant.
  // Apple's grid wants the artwork inset inside a 1024 canvas; Windows, Linux and
  // the web want the plate to fill the box.
  const CANVAS = 1024
  const variants = {
    // `mark` picks the glyph colour: on a dark plate the artwork is flattened to
    // pure white, because the yellow-to-coral ramp loses contrast against black.
    //
    // `glyph` is the mark's width as a fraction of the plate. Apple's grid puts
    // the plate at 824/1024, so the two paddings multiply — at 0.62 the mark
    // ended up occupying less than half the canvas and read as undersized in the
    // Dock. ~0.76 matches how much of the tile Apple's own icons use.
    'light': { theme: 'light', plate: CANVAS, glyph: 0.76, mark: 'colour' },
    'dark': { theme: 'dark', plate: CANVAS, glyph: 0.76, mark: 'white' },
    'light-mac': { theme: 'light', plate: 824, glyph: 0.76, mark: 'colour' },
    'dark-mac': { theme: 'dark', plate: 824, glyph: 0.76, mark: 'white' },
    // Maskable keeps a wider margin: Android crops to its own shape and the safe
    // zone is a circle inscribed in the middle 80%, so the mark must stay small.
    'light-maskable': { theme: 'light', plate: CANVAS, glyph: 0.50, mark: 'colour' },
    'dark-maskable': { theme: 'dark', plate: CANVAS, glyph: 0.50, mark: 'white' },
  }

  const whiteGlyph = await tintToSolid(glyph.buffer, [255, 255, 255])

  const masters = {}
  for (const [name, spec] of Object.entries(variants)) {
    const plate = await renderPlate(CANVAS, spec.plate, spec.theme)
    const source = spec.mark === 'white' ? { buffer: whiteGlyph } : glyph
    const mark = await placeGlyph(source, CANVAS, spec.plate * spec.glyph)
    masters[name] = await sharp(plate)
      .composite([{ input: mark.buffer, left: mark.left, top: mark.top }])
      .png(png())
      .toBuffer()
  }

  // Bare mark (no plate) plus monochrome marks for system chrome: black for
  // macOS template images (the OS recolours them), white for dark tray surfaces.
  const markOnly = await placeGlyph(glyph, CANVAS, CANVAS * 0.92)
  masters.glyph = await sharp({
    create: { width: CANVAS, height: CANVAS, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: markOnly.buffer, left: markOnly.left, top: markOnly.top }])
    .png(png())
    .toBuffer()
  masters.mono = await tintToSolid(masters.glyph, [0, 0, 0])
  masters['mono-white'] = await tintToSolid(masters.glyph, [255, 255, 255])

  // --- electron-builder -----------------------------------------------------
  const mac = variants['light-mac']
  await writeMacIcon(glyph, whiteGlyph, CANVAS, mac.plate * mac.glyph)
  await writeFile(path.join(BUILD_DIR, 'icon.png'), masters['light-mac'])
  const icoSizes = [16, 24, 32, 48, 64, 128, 256]
  await writeFile(path.join(BUILD_DIR, 'icon.ico'), buildIco(await Promise.all(
    icoSizes.map(async size => ({ size, data: await encode(masters.light, size) })),
  )))

  // macOS .icns needs the Apple-padded master at every slot. The type codes are
  // the modern PNG-capable ones (ic07/ic08/…); older icp4/icp5/icp6 are 32-bit
  // masks that Retina macOS ignores.
  const icnsFrames = [
    { type: 'ic07', size: 16 },
    { type: 'ic11', size: 32 },
    { type: 'ic12', size: 64 },
    { type: 'ic08', size: 128 },
    { type: 'ic13', size: 256 },
    { type: 'ic09', size: 256 },
    { type: 'ic14', size: 512 },
    { type: 'ic10', size: 512 },
    { type: 'ic10', size: 1024 },
  ]
  await writeFile(path.join(BUILD_DIR, 'icon.icns'), buildIcns(await Promise.all(
    icnsFrames.map(async frame => ({ type: frame.type, data: await encode(masters['light-mac'], frame.size) })),
  )))

  // Linux reads a directory of PNGs; keep the plate full-bleed there.
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512, 1024])
    await writeFile(path.join(BUILD_DIR, 'icons', `${size}.png`), await encode(masters.light, size))

  // --- browser / renderer ---------------------------------------------------
  // Deliberately small: the Electron windows have no tab strip or address bar,
  // so only the dev-in-a-browser case ever paints these. `files:` in
  // electron/builder.yml ships all of `.output/public`, so every extra size here
  // is dead weight inside the asar.
  await writeFile(path.join(PUBLIC_DIR, 'favicon.ico'), buildIco(await Promise.all(
    [16, 32, 48].map(async size => ({ size, data: await encode(masters.light, size) })),
  )))
  await writeFile(path.join(PUBLIC_DIR, 'apple-touch-icon.png'), await encode(masters.light, 180))
  await mkdir(path.join(WEB_DIR), { recursive: true })
  await writeFile(path.join(WEB_DIR, 'icon-light-48.png'), await encode(masters.light, 48))
  await writeFile(path.join(WEB_DIR, 'icon-dark-48.png'), await encode(masters.dark, 48))

  // --- inspectable variants -------------------------------------------------
  // Everything the mark can become, at sizes useful for eyeballing or exporting.
  // Kept under `build/` because that directory is not packaged, so this costs
  // nothing at runtime while staying a single source of truth.
  const THEME_DIR = path.join(BUILD_DIR, 'theme')
  await mkdir(THEME_DIR, { recursive: true })
  const themeTargets = [
    ['light', 'light', [48, 192, 512, 1024]],
    ['dark', 'dark', [48, 192, 512, 1024]],
    ['maskable-light', 'light-maskable', [512]],
    ['maskable-dark', 'dark-maskable', [512]],
    ['mono', 'mono', [48, 512]],
    ['mono-white', 'mono-white', [48, 512]],
    ['glyph', 'glyph', [512, 1024]],
  ]
  for (const [name, key, sizes] of themeTargets) {
    for (const size of sizes)
      await writeFile(path.join(THEME_DIR, `${name}-${size}.png`), await encode(masters[key], size))
  }

  // --- Electron runtime -----------------------------------------------------
  // Inline the tray and fallback payloads for the main process.
  const runtime = {
    // macOS menu bar: flat black + alpha, the OS recolours it to match.
    TRAY_TEMPLATE_16: await encode(masters.mono, 16),
    TRAY_TEMPLATE_32: await encode(masters.mono, 32),
    // Windows/Linux notification area: the taskbar decides the background, so
    // ship both weights and pick by nativeTheme at install time.
    TRAY_DARK_16: await encode(masters['mono-white'], 16),
    TRAY_DARK_32: await encode(masters['mono-white'], 32),
    TRAY_LIGHT_16: await encode(masters.mono, 16),
    TRAY_LIGHT_32: await encode(masters.mono, 32),
    // Runtime Dock fallback for development and macOS without icon styles.
    APP_ICON_DOCK_256: await encode(masters['light-mac'], 256),
    APP_ICON_DOCK_DARK_256: await encode(masters['dark-mac'], 256),
    APP_ICON_16: await encode(masters.light, 16),
  }

  const banner = [
    '// Generated by scripts/build-app-icons.mjs — do not edit by hand.',
    '// Re-run `pnpm icons:build` after changing brand/app-icon-source.png.',
    '//',
    '// Payloads are base64 PNG bytes: the main process must be able to draw an',
    '// icon in development, where electron-builder never ran and no `build/`',
    '// directory exists. Re-encoding here also keeps the source metadata out.',
    '',
  ]
  for (const [name, data] of Object.entries(runtime))
    banner.push(`export const ${name} = '${data.toString('base64')}'`, '')
  await writeFile(path.join(root, 'electron/modules/branding/icons.ts'), banner.join('\n'))

  // Report what actually shipped, so size regressions are obvious.
  const report = []
  for (const key of Object.keys(masters))
    report.push(`${key.padEnd(16)} ${(masters[key].length / 1024).toFixed(1)} kB`)
  console.log(report.join('\n'))
}

await main()
