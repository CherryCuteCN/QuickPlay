import { performance } from 'node:perf_hooks'
import variant from '@jitl/quickjs-singlefile-browser-release-sync'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'
import type { ExtensionInput } from './extensions.js'
import { EXTENSION_OUTPUT_LIMIT } from './extension-output.js'

const memoryLimit = 8 * 1024 * 1024
const stackLimit = 256 * 1024
const executionTime = 100

export async function evaluateExtension(entry: string, input: ExtensionInput): Promise<string | null> {
  const quickjs = await newQuickJSWASMModuleFromVariant(variant)
  const runtime = quickjs.newRuntime()
  try {
    runtime.setMemoryLimit(memoryLimit)
    runtime.setMaxStackSize(stackLimit)
    const context = runtime.newContext()
    try {
      const deadline = performance.now() + executionTime
      runtime.setInterruptHandler(() => performance.now() > deadline)
      const serializedInput = JSON.stringify(JSON.stringify(input))
      // The plugin receives data inside the VM. The host registers no callable functions or modules.
      const outcome = context.evalCode(`
        (function () {
          const serialize = JSON.stringify;
          const input = JSON.parse(${serializedInput});
          const extension = (function () {
            ${entry}
            ;return QuickPlayExtension;
          })();
          return serialize(extension.update(input));
        })();
      `, 'plugin.js', { type: 'global' })
      if (outcome.error) {
        outcome.error.dispose()
        return null
      }
      try {
        if (context.typeof(outcome.value) !== 'string')
          return null
        const result = context.getString(outcome.value)
        return Buffer.byteLength(result) <= EXTENSION_OUTPUT_LIMIT ? result : null
      }
      finally {
        outcome.value.dispose()
      }
    }
    finally {
      context.dispose()
    }
  }
  finally {
    runtime.dispose()
  }
}
