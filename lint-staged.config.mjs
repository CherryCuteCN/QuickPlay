const quote = (file) => `'${file.replaceAll("'", `'\\''`)}'`

export default {
  "*.{js,jsx,ts,tsx,mjs,cjs,cts,mts}": (filenames) => [
    `oxlint ${filenames.map(quote).join(" ")}`,
    "tsc --noEmit",
    "tsc -p electron/tsconfig.json --noEmit",
    "tsc -p packages/providers/tsconfig.json --noEmit",
    "tsc -p packages/player/tsconfig.json --noEmit",
  ],
}
