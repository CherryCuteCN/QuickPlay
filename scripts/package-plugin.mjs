import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'esbuild'

const [directory, output, option] = process.argv.slice(2)
if (!directory || !output || !output.toLowerCase().endsWith('.quickplay-plugin.json') || (option && option !== '--prebuilt'))
  throw new Error('Usage: pnpm plugin:pack <source-directory> <output.quickplay-plugin.json> [--prebuilt]')

const source = resolve(directory)
const manifest = JSON.parse(await readFile(resolve(source, 'manifest.json'), 'utf8'))
if ((manifest?.apiVersion !== 2 && manifest?.apiVersion !== 3) || 'entry' in manifest || 'styles' in manifest)
  throw new Error('Expected a version 2 or 3 manifest without entry or styles')

const framework = manifest.apiVersion === 3
if (framework && manifest.capabilities?.extension && manifest.capabilities.extension.network === undefined)
  manifest.capabilities.extension.network = true
let entry
let styles

if (option === '--prebuilt') {
  if (!framework)
    throw new Error('Prebuilt UI requires API version 3')
  entry = await readFile(resolve(source, 'dist/plugin.js'), 'utf8')
  try {
    styles = await readFile(resolve(source, 'dist/plugin.css'), 'utf8')
  }
  catch (error) {
    if (error.code !== 'ENOENT')
      throw error
  }
}
else {
  const bundle = await build({
    absWorkingDir: source,
    entryPoints: ['plugin.ts'],
    target: 'es2022',
    platform: framework ? 'browser' : 'neutral',
    format: 'iife',
    globalName: framework ? undefined : 'QuickPlayExtension',
    outdir: 'dist',
    bundle: true,
    minify: true,
    legalComments: 'inline',
    define: framework ? { __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' } : undefined,
    loader: framework ? { '.svg': 'dataurl', '.png': 'dataurl', '.woff2': 'dataurl' } : undefined,
    write: false,
  })
  entry = bundle.outputFiles.find(file => file.path.endsWith('.js'))?.text
  styles = bundle.outputFiles.find(file => file.path.endsWith('.css'))?.text
}

if (!entry || (!framework && styles))
  throw new Error('Invalid plugin bundle')
const payload = JSON.stringify({ ...manifest, entry, styles })
if ((!framework && Buffer.byteLength(entry) > 224 * 1024)
  || Buffer.byteLength(payload) > (framework ? 4 * 1024 * 1024 : 256 * 1024))
  throw new Error('The plugin package exceeds the size limit')

await writeFile(resolve(output), payload, { flag: 'wx' })
console.log(resolve(output))
