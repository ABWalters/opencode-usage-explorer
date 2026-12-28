import { describe, expect, test } from "bun:test"
import { checkKindOf, checkOf } from "../src/model/check-kind.ts"
import type { CheckKind } from "../src/model/check-kind.ts"

describe("check kind: the check a shell command runs, from its words", () => {
  // covers: events.check-kind
  test("the common check commands name their kind", () => {
    expect(checkKindOf("pnpm test")).toBe("test")
    expect(checkKindOf("bun test --filter api")).toBe("test")
    expect(checkKindOf("pnpm typecheck")).toBe("typecheck")
    expect(checkKindOf("pnpm exec tsc --noEmit")).toBe("typecheck")
    expect(checkKindOf("pnpm lint")).toBe("lint")
    expect(checkKindOf("pnpm format:check")).toBe("format")
    expect(checkKindOf("pnpm build")).toBe("build")
    expect(checkKindOf("pnpm check")).toBe("check")
  })

  test("flags and paths never make a check", () => {
    expect(checkKindOf("cat test.md")).toBeNull()
    expect(checkKindOf("git status --check")).toBeNull()
    expect(checkKindOf("ls test/")).toBeNull()
    expect(checkKindOf("git status\nls test/")).toBeNull()
  })

  test("the first matching word decides when a line names more than one check", () => {
    expect(checkKindOf("pnpm typecheck && pnpm lint")).toBe("typecheck")
    expect(checkKindOf("")).toBeNull()
  })

  // covers: events.check-kind
  test("mise tasks, suffixed scripts and path-prefixed checkers name their kind", () => {
    expect(checkKindOf("mise run test")).toBe("test")
    expect(checkKindOf("mise run specs:lint")).toBe("lint")
    expect(checkKindOf("mise r check:fast")).toBe("check")
    expect(checkKindOf("pnpm lint:boards")).toBe("lint")
    expect(checkKindOf("pnpm run check:owners")).toBe("check")
    expect(checkKindOf("pnpm test:e2e")).toBe("test")
    expect(checkKindOf("./node_modules/.bin/tsc --noEmit")).toBe("typecheck")
    expect(checkKindOf("node_modules/.bin/vitest run")).toBe("test")
    expect(checkKindOf("npx playwright test")).toBe("test")
    expect(checkKindOf("playwright test")).toBe("test")
    expect(checkKindOf("node --test test/")).toBe("test")
  })

  // covers: events.check-kind
  test("a wrapper is skipped, so the program it runs is judged", () => {
    expect(checkKindOf("timeout 600 pnpm test")).toBe("test")
    expect(checkKindOf("timeout -s KILL 600 pnpm typecheck")).toBe("typecheck")
    expect(checkKindOf("gtimeout 10m ./node_modules/.bin/oxlint .")).toBe("lint")
    expect(checkKindOf("nice -n 5 bun test")).toBe("test")
    expect(checkKindOf("CI=1 time -p pnpm test")).toBe("test")
    expect(checkKindOf("env -i pnpm build")).toBe("build")
    expect(checkKindOf("timeout 30 cat test.md")).toBeNull()
  })

  // covers: events.check-kind
  test("a check on a later line counts; a heredoc body is data and names no check", () => {
    expect(checkKindOf("cd api\npnpm test")).toBe("test")
    expect(checkKindOf("cat > notes.md <<'EOF'\npnpm test\ntsc\nEOF\ngit status")).toBeNull()
    expect(checkKindOf("cat > notes.md <<'EOF'\nline\nEOF\npnpm lint")).toBe("lint")
  })

  // covers: events.check-kind
  test("a probe for a checker runs nothing", () => {
    expect(checkKindOf("command -v tsc")).toBeNull()
    expect(checkKindOf("which tsc")).toBeNull()
  })

  // covers: events.check-kind
  test("the segment that runs the check is named, so a chain is labelled by it", () => {
    expect(checkOf("sed -n 1,5p a.md && pnpm test | tail -5")).toEqual({
      kind: "test",
      segment: "pnpm test",
      key: "pnpm test",
    })
    expect(checkOf("cd repo && timeout 600 bun test")?.segment).toBe("timeout 600 bun test")
    expect(checkOf("git diff")).toBeNull()
  })

  // covers: events.check-kind
  test("a check's key is its program and arguments, without wrappers or redirections", () => {
    expect(checkOf("CI=1 timeout 600 bun test --filter api 2>&1 | tail")?.key).toBe(
      "bun test --filter api",
    )
    expect(checkOf("CI=1 ./node_modules/.bin/tsc --noEmit")?.key).toBe("tsc --noEmit")
    expect(checkOf("pnpm test >out.txt")?.key).toBe("pnpm test")
  })
})

describe("check kind: quoting, heredocs, packages, flag values and subshells", () => {
  // covers: events.check-kind
  test("quoted text is data: a newline or separator inside quotes names no check", () => {
    expect(checkKindOf('git commit -m "fix\npnpm test"')).toBeNull()
    expect(checkKindOf('echo "a && pnpm test"')).toBeNull()
    expect(checkKindOf("echo 'pnpm test'")).toBeNull()
  })

  // covers: events.check-kind
  test("a backslash-newline joins two lines into one command", () => {
    expect(checkKindOf("pnpm \\\n  test")).toBe("test")
    expect(checkKindOf("timeout 600 \\\npnpm test")).toBe("test")
  })

  // covers: events.check-kind
  test("every heredoc body is skipped, not only the first", () => {
    expect(checkKindOf("cat <<A\nhello\nA\ncat <<B\npnpm test\nB")).toBeNull()
    expect(checkKindOf("cat <<A\nhello\nA\npnpm lint")).toBe("lint")
    expect(checkKindOf("cat <<-EOF\n\tpnpm test\n\tEOF\npnpm lint")).toBe("lint")
  })

  // covers: events.check-kind
  test("package commands install or search; they run no check", () => {
    expect(checkKindOf("pnpm add -D vitest")).toBeNull()
    expect(checkKindOf("npm install tsc")).toBeNull()
    expect(checkKindOf("pnpm search test")).toBeNull()
    expect(checkKindOf("cargo search clippy")).toBeNull()
    expect(checkKindOf("bun add typescript")).toBeNull()
  })

  // covers: events.check-kind
  test("a runner's flag value is not a task name", () => {
    expect(checkKindOf("mise -C test run build")).toBe("build")
    expect(checkKindOf("mise run -j 2 test")).toBe("test")
    expect(checkKindOf("pnpm --filter test typecheck")).toBe("typecheck")
  })

  // covers: events.check-kind
  test("a subshell and a command substitution are commands", () => {
    expect(checkKindOf("(cd api && pnpm test)")).toBe("test")
    expect(checkKindOf("echo $(pnpm lint)")).toBe("lint")
  })

  // covers: events.check-kind
  test("wrapper options with a value take that value", () => {
    expect(checkKindOf("timeout --signal KILL 600 pnpm test")).toBe("test")
    expect(checkKindOf("timeout --kill-after 5 600 pnpm lint")).toBe("lint")
    expect(checkKindOf("env -i FOO=1 pnpm build")).toBe("build")
  })

  // covers: events.check-kind
  test("the directory a cd sets is part of the check's key", () => {
    expect(checkOf("cd api && pnpm test")?.key).toBe("cd api && pnpm test")
    expect(checkOf("cd web && pnpm test")?.key).not.toBe(checkOf("cd api && pnpm test")?.key)
  })
})

describe("check kind: runner recursion, wrappers and tools that only print", () => {
  // covers: events.check-kind
  test("a runner's exec or run hands the words to the program it names", () => {
    expect(checkKindOf("pnpm exec bun test")).toBe("test")
    expect(checkKindOf("npx turbo run lint")).toBe("lint")
    expect(checkKindOf("turbo run test")).toBe("test")
    expect(checkKindOf("mise exec -- cargo test -p lens")).toBe("test")
    expect(checkKindOf("mise exec node@24.24.0 -- pnpm run build")).toBe("build")
    expect(checkKindOf("npx playwright test")).toBe("test")
  })

  // covers: events.check-kind
  test("cargo fmt is a format run, not a build later in the chain", () => {
    expect(
      checkKindOf("flock lock.file cargo fmt --all && flock lock.file cargo build -p app"),
    ).toBe("format")
  })

  // covers: events.check-kind
  test("flock skips its lock file, so the command it runs is judged", () => {
    expect(checkKindOf("flock ~/.cache/v.lock mise exec -- cargo build -p lens")).toBe("build")
    expect(checkKindOf("env CARGO_TARGET_DIR=t flock -w 5 v.lock cargo test")).toBe("test")
  })

  // covers: events.check-kind
  test("python runs a check as a module; a help or print flag runs none", () => {
    expect(checkKindOf("python3 -m unittest discover -s scripts/tests")).toBe("test")
    expect(checkKindOf("python -m pytest -q")).toBe("test")
    expect(checkKindOf("python3 - <<'PY'\nprint(1)\nPY")).toBeNull()
    expect(checkKindOf("playwright --help | head -80")).toBeNull()
    expect(checkKindOf("playwright screenshot --viewport-size 1x1 http://x a.png")).toBeNull()
    expect(
      checkKindOf("./node_modules/.bin/oxlint -c .oxlintrc.json --print-config x.cjs"),
    ).toBeNull()
  })

  // covers: events.check-kind
  test("mise run ci is the check gate; npm ci installs and names no check", () => {
    expect(checkKindOf("mise run ci")).toBe("check")
    expect(checkKindOf("npm ci")).toBeNull()
  })

  // covers: events.check-kind
  test("a check after a heredoc is a run, even when the heredoc body names checks", () => {
    expect(checkKindOf("cat <<'EOF' > n.md\npnpm test\nEOF\npnpm lint")).toBe("lint")
    expect(checkKindOf("cat <<'EOF' > n.md\npnpm test\nEOF")).toBeNull()
  })
})

describe("check kind: one row per reviewed command shape", () => {
  // covers: events.check-kind
  const shapes: Array<[string, CheckKind | null]> = [
    ["make clean build", "build"],
    ["make -j 8 test", "test"],
    ["cargo +nightly test", "test"],
    ["pnpm --reporter silent test", "test"],
    ["uv run --with pytest-cov pytest", "test"],
    ["npx -p typescript tsc", "typecheck"],
    ["make ci", "check"],
    ["just ci", "check"],
    ['out="$(pnpm test 2>&1)"', "test"],
    ["echo $((1<<4)) && pnpm lint", "lint"],
    ["npx vite build", "build"],
    ["bun --config /dev/null test test/a.ts", "test"],
    ["cargo run -- test", null],
    ["npm ci", null],
    ["pnpm add -D vitest", null],
    ["ps -eo args | grep vitest", null],
    ["npm view vitest version", null],
    ["pnpm exec bun test --help", null],
    ["flock /tmp/x.lock cargo build", "build"],
    ["mise run -C sub test", "test"],
    ["timeout --signal KILL 600 pnpm test", "test"],
  ]
  for (const [command, kind] of shapes) {
    test(`${command} -> ${kind ?? "no check"}`, () => {
      expect(checkKindOf(command)).toBe(kind)
    })
  }

  // covers: events.check-kind
  test("a workdir supplies the start directory for the check key", () => {
    expect(checkOf("pnpm test", "/w")?.key).toBe("cd /w && pnpm test")
    expect(checkOf("cd /x && pnpm test", "/w")?.key).toBe("cd /x && pnpm test")
  })
})
