import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

async function logoAt(source, width, centerX, centerY, scale = 1) {
  const { data, info } = await sharp(source)
    .resize(width * scale, null)
    .png()
    .toBuffer({ resolveWithObject: true })
  return {
    input: data,
    left: Math.round(centerX * scale - info.width / 2),
    top: Math.round(centerY * scale - info.height / 2),
  }
}

function canvas(width, height, artwork, scale = 1) {
  return sharp(Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}">${artwork}</svg>`,
  ))
}

// NSIS Modern UI expects uncompressed BMP artwork with bottom-up BGR rows.
async function writeWizardBitmap(file, artwork) {
  const { data, info: { width, height } } = await artwork.removeAlpha().raw()
    .toBuffer({ resolveWithObject: true })
  const stride = Math.ceil(width * 3 / 4) * 4
  const bitmap = Buffer.alloc(54 + stride * height)
  bitmap.write('BM')
  bitmap.writeUInt32LE(bitmap.length, 2)
  bitmap.writeUInt32LE(54, 10)
  bitmap.writeUInt32LE(40, 14)
  bitmap.writeInt32LE(width, 18)
  bitmap.writeInt32LE(height, 22)
  bitmap.writeUInt16LE(1, 26)
  bitmap.writeUInt16LE(24, 28)
  bitmap.writeUInt32LE(stride * height, 34)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = (y * width + x) * 3
      const offset = 54 + (height - y - 1) * stride + x * 3
      bitmap[offset] = data[pixel + 2]
      bitmap[offset + 1] = data[pixel + 1]
      bitmap[offset + 2] = data[pixel]
    }
  }
  await writeFile(file, bitmap)
}

export async function buildInstallerArt(directory, bunny, wordmark) {
  await mkdir(directory, { recursive: true })

  const sidebar = canvas(164, 314, `
    <defs>
      <linearGradient id="panel" x2="0" y2="1">
        <stop stop-color="#303030"/><stop offset="1" stop-color="#181818"/>
      </linearGradient>
    </defs>
    <path d="M0 0h164v314H0z" fill="url(#panel)"/>
    <g fill="none" stroke="#fff" stroke-opacity=".11">
      <circle cx="82" cy="137" r="46"/><circle cx="82" cy="137" r="58"/>
      <circle cx="82" cy="137" r="71"/><circle cx="82" cy="137" r="84"/>
      <path d="M25 239h114" stroke-opacity=".22" stroke-linecap="round"/>
    </g>
    <path d="M25 239h49" stroke="#e6e6e6" stroke-width="2" stroke-linecap="round"/>
    <circle cx="74" cy="239" r="3" fill="#f4f4f4"/>
  `).composite([await logoAt(bunny, 98, 82, 137)])
  const header = canvas(150, 57, `
    <path d="M0 0h150v57H0z" fill="#fff"/>
  `).composite([await logoAt(wordmark, 113, 73, 28)])

  await Promise.all([
    writeWizardBitmap(path.join(directory, 'sidebar.bmp'), sidebar),
    writeWizardBitmap(path.join(directory, 'header.bmp'), header),
    ...[1, 2].map(async (scale) => {
      // Finder draws the app and Applications icons at (180, 203) and (460, 203).
      const background = canvas(640, 340, `
        <defs>
          <linearGradient id="panel" x2="0" y2="1">
            <stop stop-color="#fff"/><stop offset="1" stop-color="#e9e9ef"/>
          </linearGradient>
        </defs>
        <path d="M0 0h640v340H0z" fill="#f4f4f4"/>
        <rect x="28" y="105" width="584" height="188" rx="28" fill="url(#panel)" stroke="#dcdce2"/>
        <g fill="none" stroke="#a1a1aa" stroke-opacity=".26">
          <circle cx="180" cy="203" r="60"/><circle cx="180" cy="203" r="70"/>
          <circle cx="460" cy="203" r="60"/><circle cx="460" cy="203" r="70"/>
        </g>
        <circle cx="320" cy="203" r="20" fill="#252525"/>
        <path d="M311 203h17m-6-6 6 6-6 6" fill="none" stroke="#fafafa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      `, scale).composite([await logoAt(wordmark, 185, 320, 58, scale)])
      await background.png().toFile(path.join(directory, scale === 1 ? 'background.png' : 'background@2x.png'))
    }),
  ])
}
