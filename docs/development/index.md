# Local development

Please follow the [Contributor Code of Conduct](https://github.com/CherryCuteCN/QuickPlay/blob/main/CODE_OF_CONDUCT.md) when participating in QuickPlay.

## Requirements

Use Node.js 24, which the desktop verification workflow uses, and pnpm 12.16.1, which is pinned in `package.json`. Run the commands below from the repository root.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
```

The install uses the committed lockfile and prepares Nuxt's generated types for the renderer.

## Run the desktop app

**Terminal 1** starts the Nuxt renderer. Keep port 3000 free and leave this terminal running. Electron loads the renderer from `http://localhost:3000`.

```sh
pnpm dev
```

**Terminal 2** compiles the Electron main process and preload script, then launches QuickPlay. Run this after Nuxt reports that it is ready.

```sh
pnpm electron:dev
```

Nuxt reloads interface changes as you edit files in `app/`. After editing the Electron main process or preload script, quit QuickPlay and rerun `pnpm electron:dev` to rebuild and relaunch it.

## Lint and test

```sh
pnpm lint
pnpm test
```

`pnpm lint` runs Oxlint and TypeScript checks across `app/`, `electron/`, workspace packages, and `tests/`. `pnpm test` runs the full Vitest suite in Node.js.

To rerun tests as files change, use `pnpm test:watch`. To run a single test file, pass its path to `pnpm test`.

```sh
pnpm test tests/player/queue.test.ts
```

## Build an installer

```sh
pnpm electron:pack --publish never
```

This generates the app icons and static renderer, compiles Electron, and writes the installer for your current platform to `release/`. The `--publish never` flag keeps the build local. See the [release guide](https://github.com/CherryCuteCN/QuickPlay/blob/main/electron/RELEASING.md) for architecture flags and signing requirements.

## Related pages

- [Project structure](./project-structure.md)
- [Plugin APIs](../plugins/index.md)
