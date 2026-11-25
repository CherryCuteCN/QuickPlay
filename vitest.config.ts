import { defineConfig } from 'vitest/config'

// The suite lives at the repository root rather than beside the sources, so the
// two library packages keep a clean `include: ["src"]` for their own typechecks
// and test-only imports never leak into a published entry point.
//
// Both packages are plain TypeScript with no DOM globals of their own: the
// engine takes an injected audio element and the provider layer only uses
// `fetch`/`WebSocket`, so the suite runs in Node without a browser environment.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    clearMocks: true,
  },
})
