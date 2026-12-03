import { spawn } from 'node:child_process'
import electron from 'electron'

const child = spawn(electron, ['.', ...process.argv.slice(2)], {
  env: { ...process.env, ELECTRON_RENDERER_URL: 'http://localhost:3000' },
  stdio: 'inherit',
})

child.on('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
