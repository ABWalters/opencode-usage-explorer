import cloudflare from "@cloudflare/oxlint-config"
import { defineConfig } from "oxlint"

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  // `pnpm typecheck` (tsc) is the compiler gate, so the preset does not run it a second time.
  options: { typeCheck: false },
  ignorePatterns: [
    ...cloudflare.ignorePatterns,
    "dist/**",
    "docs/design/**",
    "gui-experimental.cjs",
  ],
  rules: {
    // zod's documented import style is `import * as z`.
    "import/no-namespace": ["error", { ignore: ["zod/mini"] }],
    // The repo omits an absent optional key on purpose (`...(x ? { x } : {})`): wire shapes
    // and test equality treat a missing key and an explicit `undefined` differently.
    "quality/no-conditional-empty-object-spread": "off",
    // Host, database and JSON boundaries are opaque by design and are parsed at the edge.
    "quality/no-unknown-returns": "off",
    "quality/no-unsafe-dictionary-type": "off",
    // The GUI is Solid, not React: these React rules misfire on `class=`, refs, `use*` names
    // and Solid's untracked reads.
    "react/immutability": "off",
    "react/no-unescaped-entities": "off",
    "react/no-unknown-property": "off",
    "react/purity": "off",
    "react/refs": "off",
    "react/rules-of-hooks": "off",
    // No import cycles.
    "import/no-cycle": "error",
    // Only the database layer opens bun:sqlite (see the override below).
    "no-restricted-imports": [
      "error",
      { paths: [{ name: "bun:sqlite", message: "Open the database only in src/server/db/." }] },
    ],
  },
  overrides: [
    {
      // bun's `expect(promise).rejects` is typed as a plain object but must be awaited.
      files: ["test/**"],
      rules: { "typescript/await-thenable": "off" },
    },
    {
      // SQLite rows arrive untyped, so the database layer asserts their shape in one place;
      // tests and the preview build fakes and fixtures.
      files: ["src/server/db/**", "test/**", "preview/**"],
      rules: { "typescript/no-unsafe-type-assertion": "off" },
    },
    {
      // Tests fake large host objects with `as unknown as`.
      files: ["test/**"],
      rules: { "quality/no-chained-type-assertions": "off" },
    },
    {
      // CLI scripts and the preview server print to the terminal on purpose.
      files: ["preview/**", "scripts/**"],
      rules: { "no-console": "off" },
    },
    {
      // The fake host rejects with plain `{ type, message }` objects, as the real RPC host does.
      files: ["preview/fake/**"],
      rules: { "typescript/only-throw-error": "off", "prefer-promise-reject-errors": "off" },
    },
    {
      // The host loads gui/init.js as a CommonJS plugin script (plugin.toml; bundle.js is
      // module.exports), so it must use require rather than import.
      files: ["gui/init.js"],
      rules: { "typescript/no-require-imports": "off" },
    },
    {
      files: ["src/server/**", "test/**", "scripts/**"],
      rules: { "no-restricted-imports": "off" },
    },
  ],
})
