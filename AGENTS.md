# Agent rules

- **pnpm only.** Install, add, remove, and run scripts with `pnpm` (`pnpm exec`, `pnpm dlx`). Do not use `npm`, `yarn`, `bun`, or `npx`, and do not write their lockfiles.
- **No browser.** Do not open a browser or use any browser action (navigate, click, snapshot, screenshot, CDP, computer use). Verify with tests, the type checker, or lint.
- **No dev server.** Do not run `pnpm dev`, `pnpm preview`, `nuxt dev`, `nuxt preview`, or any other command that serves the app, including in the background. If a check needs a running app, stop and tell the user.
- **English comments only.**
- **No `co-` attribution.** Do not add `Co-authored-by` or any other `Co-` / `co-` credit in commits, PR text, comments, or file headers.
