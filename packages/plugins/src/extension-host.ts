import { Worker } from 'node:worker_threads'
import type { ExtensionInput, ExtensionOutput } from './extensions.js'
import { parseExtensionOutput } from './extension-output.js'
import type { ExtensionPluginManifest } from './manifest.js'
import type { ActivePlugin } from './store.js'

const workerLimit = 4
const workerTimeout = 3000
let workers = 0

async function runWorker(path: string, entry: string, input: ExtensionInput, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted()
  const worker = new Worker(path, {
    env: {},
    execArgv: [],
    workerData: { entry, input },
    resourceLimits: { maxOldGenerationSizeMb: 32, stackSizeMb: 2 },
  })
  try {
    return await new Promise((resolve) => {
      const stop = () => resolve(null)
      const timer = setTimeout(stop, workerTimeout)
      worker.once('message', resolve)
      worker.once('error', stop)
      worker.once('exit', stop)
      signal.addEventListener('abort', stop, { once: true })
      worker.once('exit', () => {
        signal.removeEventListener('abort', stop)
        clearTimeout(timer)
      })
    })
  }
  finally {
    await worker.terminate()
  }
}

export async function runExtension(
  path: string,
  active: ActivePlugin<ExtensionPluginManifest>,
  input: ExtensionInput,
): Promise<ExtensionOutput | null> {
  const { manifest, signal } = active
  const grant = manifest.capabilities.extension
  if (workers >= workerLimit || signal.aborted || !grant.surfaces.includes(input.surface))
    return null
  workers += 1
  try {
    const output = await runWorker(path, manifest.entry, input, signal)
    return signal.aborted ? null : parseExtensionOutput(output, grant.permissions, input.action !== null)
  }
  catch {
    return null
  }
  finally {
    workers -= 1
  }
}
