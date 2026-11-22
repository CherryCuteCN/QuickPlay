const quote = (file) => `'${file.replaceAll("'", `'\\''`)}'`

export default {
  "*.{js,jsx,ts,tsx,mjs,cjs}": (filenames) => [
    `oxlint ${filenames.map(quote).join(" ")}`,
    "tsc --noEmit",
  ],
}
