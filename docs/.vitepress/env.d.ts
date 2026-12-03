// Vite loads stylesheets during the build, so TypeScript only needs a shim for
// the side-effect imports in `.vitepress/theme`.
declare module '*.css'

// Theme components are compiled by Vite; the standalone type check only needs
// to resolve their default exports.
declare module '*.vue' {
  import type { DefineComponent } from 'vue'

  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}
