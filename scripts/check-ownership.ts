// Ownership check: each shared thing has one home. It fails when a time constant or the Retry
// button class (`tu-retry`) appears outside its home. LEGACY lists today's copies; each later
// step moves a copy home and deletes its entry. The target is an empty LEGACY.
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

// LEGACY: today's copies, as [rule, file]. Each later step moves a copy to its home and deletes
// its line here (the check fails on a line that is no longer needed). Target: `[]`.
const LEGACY: ReadonlyArray<readonly [rule: string, file: string]> = [
  ["time", "gui.tsx"],
  ["time", "preview/fake/capacity.ts"],
  ["time", "preview/fake/totals.ts"],
  ["time", "scripts/profile.ts"],
  ["time", "src/gui/state/capacity-core.ts"],
  ["time", "src/model/capacity.ts"],
  ["time", "src/model/dates.ts"],
  ["time", "src/model/idle.ts"],
  ["time", "src/model/zone.ts"],
  ["time", "src/server/capacity/claude.ts"],
  ["time", "src/server/capacity/read.ts"],
  ["time", "src/server/db/usage-sql.ts"],
  ["time", "src/server/rollup/window.ts"],
  ["time", "src/server/tools/cache.ts"],
  ["time", "src/server/totals.ts"],
  ["time", "test/idle.test.ts"],
  ["time", "test/rollup-kit.ts"],
  ["time", "test/server-session-bounds.test.ts"],
  ["retry", "src/gui/capacity/rows.tsx"],
  ["retry", "src/gui/states/notices.tsx"],
  ["retry", "src/gui/styles/base.css"],
  ["retry", "src/gui/tools/ranked.tsx"],
  ["retry", "src/gui/tools/rows.tsx"],
]

const allowed = new Set(LEGACY.map(([rule, file]) => `${rule} ${file}`))
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((f) => /\.(ts|tsx|css)$/.test(f) && f !== "scripts/check-ownership.ts")

const offenders = new Set<string>()
const problems: string[] = []
for (const file of files) {
  const text = readFileSync(file, "utf8")
  for (const rule of RULES) {
    if (!rule.pattern.test(text) || file.startsWith(rule.home)) continue
    const key = `${rule.name} ${file}`
    offenders.add(key)
    if (!allowed.has(key)) problems.push(`${file}: ${rule.what} outside ${rule.home}`)
  }
}
for (const key of allowed) {
  if (!offenders.has(key)) problems.push(`LEGACY entry no longer needed, remove it: ${key}`)
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem)
  process.exit(1)
}
console.log(`ownership: ok (${allowed.size} legacy copies still to move)`)
