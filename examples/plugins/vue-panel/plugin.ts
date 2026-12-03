import { createApp, h, ref } from 'vue'
import { pluginUiHost } from '@quickplay/plugins'
import './style.css'

const host = pluginUiHost()
const name = ref('')
const count = ref(0)
const result = ref('')

async function checkPublicEndpoint(): Promise<void> {
  try {
    const response = await fetch('https://example.com/')
    result.value = `Public HTTPS response: ${response.status}`
  }
  catch {
    result.value = 'The public endpoint could not be reached.'
  }
}

async function applyTheme(): Promise<void> {
  result.value = await host.invoke({ type: 'appearance.theme', value: 'dark' })
    ? 'QuickPlay theme updated.'
    : 'Theme request declined.'
}

createApp({
  setup: () => () => h('main', [
    h('h1', 'Vue Workbench'),
    h('label', [
      'Name',
      h('input', {
        value: name.value,
        onInput: (event: Event) => { name.value = (event.target as HTMLInputElement).value },
      }),
    ]),
    h('p', `Hello ${name.value || 'there'}. Button presses: ${count.value}`),
    h('button', { onClick: () => { count.value += 1 } }, 'Count a press'),
    h('button', { onClick: applyTheme }, 'Set QuickPlay to dark'),
    h('button', { onClick: checkPublicEndpoint }, 'Test HTTPS'),
    h('p', { role: 'status' }, result.value),
  ]),
}).mount('#app')

host.resize(280)
