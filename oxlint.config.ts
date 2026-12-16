import cloudflare from "@cloudflare/oxlint-config"
import { defineConfig } from "oxlint"

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  // `pnpm typecheck` (tsc) is the compiler gate, so the preset does not run it a second time.
  options: { typeCheck: false },
  ignorePatterns: [...cloudflare.ignorePatterns, "dist/**", "gui-experimental.cjs"],
  rules: {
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
      files: ["**/*"],
      rules: {
        // Migration baseline: each rule below is enabled again in its own commit.
        "import/no-namespace": "off",
        "quality/no-chained-type-assertions": "off",
        "quality/no-conditional-empty-object-spread": "off",
        "quality/no-unknown-returns": "off",
        "quality/no-unsafe-dictionary-type": "off",
        "react/immutability": "off",
        "react/no-unescaped-entities": "off",
        "react/no-unknown-property": "off",
        "react/purity": "off",
        "react/refs": "off",
        "react/rules-of-hooks": "off",
        "typescript/no-unsafe-type-assertion": "off",
        "unicorn/consistent-function-scoping": "off",
      },
    },
    {
      // bun's `expect(promise).rejects` is typed as a plain object but must be awaited.
      files: ["test/**"],
      rules: { "typescript/await-thenable": "off" },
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
      files: ["src/server/**", "test/**", "scripts/**"],
      rules: { "no-restricted-imports": "off" },
    },
  ],
})
