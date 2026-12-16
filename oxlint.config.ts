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
        "@nkzw/no-instanceof": "off",
        curly: "off",
        eqeqeq: "off",
        "no-console": "off",
        "no-promise-executor-return": "off",
        "prefer-promise-reject-errors": "off",
        "preserve-caught-error": "off",
        "import/consistent-type-specifier-style": "off",
        "import/no-namespace": "off",
        "quality/no-array-filter-map": "off",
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
        "typescript/array-type": "off",
        "typescript/await-thenable": "off",
        "typescript/no-floating-promises": "off",
        "typescript/no-import-type-side-effects": "off",
        "typescript/no-misused-promises": "off",
        "typescript/no-misused-spread": "off",
        "typescript/no-unnecessary-type-assertion": "off",
        "typescript/no-unsafe-assignment": "off",
        "typescript/no-unsafe-member-access": "off",
        "typescript/no-unsafe-return": "off",
        "typescript/no-unsafe-type-assertion": "off",
        "typescript/only-throw-error": "off",
        "typescript/require-array-sort-compare": "off",
        "typescript/unbound-method": "off",
        "typescript/use-unknown-in-catch-callback-variable": "off",
        "unicorn/catch-error-name": "off",
        "unicorn/consistent-function-scoping": "off",
        "unicorn/numeric-separators-style": "off",
        "unicorn/prefer-at": "off",
        "unicorn/prefer-set-has": "off",
        "unicorn/prefer-string-raw": "off",
        "unicorn/prefer-string-replace-all": "off",
      },
    },
    {
      files: ["src/server/**", "test/**", "scripts/**"],
      rules: { "no-restricted-imports": "off" },
    },
  ],
})
