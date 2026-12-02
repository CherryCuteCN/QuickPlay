const quote = (file) => `'${file.replaceAll("'", `'\\''`)}'`

export default {
  "*.{js,jsx,ts,tsx,mjs,cjs,cts,mts}": (filenames) => [
    `oxlint ${filenames.map(quote).join(" ")}`,
    "tsc --noEmit",
    "tsc -p electron/tsconfig.json --noEmit",
    "tsc -p packages/providers/tsconfig.json --noEmit",
    "tsc -p packages/log/tsconfig.json --noEmit",
    "tsc -p packages/player/tsconfig.json --noEmit",
    "tsc -p packages/lyrics/tsconfig.json --noEmit",
    "tsc -p packages/notify/tsconfig.json --noEmit",
    "tsc -p tests/tsconfig.json --noEmit",
    // The suite is small and fast, so run it whole rather than trying to map
    // staged sources onto their test files.
    "vitest run",
  ],
}
