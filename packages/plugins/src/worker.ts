import { parentPort, workerData } from 'node:worker_threads'
import type { ExtensionInput } from './extensions.js'
import { evaluateExtension } from './sandbox.js'

const { entry, input } = workerData as { entry: string, input: ExtensionInput }
void evaluateExtension(entry, input).then(
  value => parentPort?.postMessage(value),
  () => parentPort?.postMessage(null),
)
