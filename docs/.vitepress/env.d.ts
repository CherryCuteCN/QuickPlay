// Vite loads stylesheets during the build, so TypeScript only needs a shim for
// the side-effect imports in `.vitepress/theme`.
declare module '*.css'
