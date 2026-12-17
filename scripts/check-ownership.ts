// Ownership check: each shared thing has one home. It fails when a time constant or the Retry
// button class (`tu-retry`) appears outside its home.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

const TIME_HOME = "src/shared/time.ts"
const RETRY_HOME = "src/gui/ui/"

// Time constants: `const NAME = 60_000` (or `5 * 60_000`) for a minute, quarter, hour or day.
const DECLARATION = /^\s*(?:export\s+)?const\s+\w+\s*(?::[^=\n]+)?=\s*/.source
const TIME_VALUE = /(?:\d[\d_]*\s*\*\s*)*(?:60_000|900_000|3_600_000|86_400_000)\s*$/.source
const RULES = [
  {
    name: "time",
    what: "time constant",
    home: TIME_HOME,
    pattern: new RegExp(DECLARATION + TIME_VALUE, "m"),
  },
  { name: "retry", what: "Retry button class", home: RETRY_HOME, pattern: /\btu-retry\b/ },
] as const

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
  encoding: "utf8",
})
  .split("\n")
  .filter(
    (f) =>
      /\.(ts|tsx|css)$/.test(f) &&
      f !== "scripts/check-ownership.ts" &&
      !f.startsWith("docs/design/"),
  )

const problems: Array<string> = []
for (const file of files) {
  const text = readFileSync(file, "utf8")
  for (const rule of RULES) {
    if (!rule.pattern.test(text) || file.startsWith(rule.home)) {
      continue
    }
    problems.push(`${file}: ${rule.what} outside ${rule.home}`)
  }
}

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(problem)
  }
  process.exit(1)
}
console.log("ownership: ok")
