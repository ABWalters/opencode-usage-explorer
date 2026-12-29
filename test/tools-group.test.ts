import { describe, expect, test } from "bun:test"
import { estimateTokens } from "../src/model/tools/estimate.ts"
import { extensionOf, groupOf } from "../src/model/tools/group.ts"
import { rowLabel } from "../src/model/tools/label.ts"
import { clipLabel } from "../src/model/tools/label.ts"
import { redactSecrets } from "../src/model/tools/redact.ts"
import { shellGroup } from "../src/model/tools/shell-group.ts"

const g = shellGroup

describe("shellGroup", () => {
  test("first binary, with the subcommand for the known tools", () => {
    expect(g("git status --short")).toBe("git status")
    expect(g("pnpm test -- --watch")).toBe("pnpm test")
    expect(g("gh pr view 12 --json title")).toBe("gh pr view")
    expect(g("gh api repos/a/b/pulls")).toBe("gh api")
    expect(g("docker compose up -d")).toBe("docker compose")
    expect(g("uv run pytest")).toBe("uv run")
    expect(g("cargo build --release")).toBe("cargo build")
    expect(g("rg -n foo src")).toBe("rg")
    expect(g("/usr/bin/ssh host ls")).toBe("ssh")
    expect(g("./scripts/deploy push --yes")).toBe("deploy")
  })
  test("never shows arguments", () => {
    expect(g("curl -s https://x.test/?a=1")).toBe("curl")
    expect(g("git commit -m 'a && b'")).toBe("git commit")
  })
  test("strips cd, export, set, source and assignment prefixes", () => {
    expect(g("cd /x/y && git diff HEAD~1")).toBe("git diff")
    expect(g("export A=1 && source ./env.sh && pnpm build")).toBe("pnpm build")
    expect(g("A=b; C=d; rg foo")).toBe("rg")
    expect(g("set -e\nls -la")).toBe("ls")
    expect(g("(cd x && ls)")).toBe("ls")
  })
  test("strips wrappers", () => {
    expect(g("nice -n 10 bun test")).toBe("bun test")
    expect(g("FOO=1 time timeout 30 cargo build")).toBe("cargo build")
    expect(g("sudo -u deploy env A=b nohup node x.js")).toBe("node")
    // Option values are not the command: a signal name, a flock lock file.
    expect(g("timeout --signal KILL 600 pnpm test")).toBe("pnpm test")
    expect(g("flock -w 5 /tmp/lock.file cargo build")).toBe("cargo build")
  })
  test("mise run skips option values before the task", () => {
    expect(g("mise run -C sub test")).toBe("mise run test")
    expect(g("mise run --env ci -q lint")).toBe("mise run lint")
  })
  test("bash -c and python3 -c are their own groups", () => {
    expect(g("bash -c 'echo hi'")).toBe("bash -c")
    expect(g("python3 -c 'print(1)'")).toBe("python3 -c")
    expect(g("bash scripts/x.sh")).toBe("bash")
  })
  test("loops, if and heredocs are scripts", () => {
    expect(g("for f in *.md; do wc -l $f; done")).toBe("(script)")
    expect(g("cd x && while read l; do echo $l; done < f")).toBe("(script)")
    expect(g("if [ -f x ]; then cat x; fi")).toBe("(script)")
    expect(g("python3 - <<'EOF'\nprint(1)\nEOF")).toBe("(script)")
    expect(g("cat <<EOF > f\nx\nEOF")).toBe("(script)")
    expect(g("cat <<< hi")).toBe("cat")
  })
  test("rough edges: a ; chain and a flag before the subcommand", () => {
    expect(g("cd x; git log -3")).toBe("git log")
    expect(g("sleep 1; curl -s x | jq")).toBe("curl")
    expect(g("echo ---; git status")).toBe("git status")
    expect(g("git -C ../repo log --oneline")).toBe("git log")
    expect(g("git --no-pager -c a=b diff")).toBe("git diff")
    expect(g("pnpm --filter web build")).toBe("pnpm build")
    expect(g("gh -R a/b pr list")).toBe("gh pr list")
  })
  test("mise exec is unwrapped, other mise commands keep their subcommand", () => {
    expect(g("mise exec -- bun test")).toBe("bun test")
    expect(g("mise run build")).toBe("mise run build")
    expect(g("mise run specs:lint -- --fix")).toBe("mise run specs:lint")
    expect(g("mise run -q")).toBe("mise run")
    expect(g("mise run $TASK")).toBe("mise run")
  })
  test("only the first pipe stage counts; empty and long names are safe", () => {
    expect(g("ls -la | head")).toBe("ls")
    expect(g("")).toBe("(shell)")
    expect(g("# note\nls")).toBe("ls")
    expect(g(`${"x".repeat(80)} a`).length).toBeLessThanOrEqual(40)
  })
})

describe("groupOf", () => {
  test("by tool", () => {
    expect(groupOf("shell", "cd a && git status")).toBe("git status")
    expect(groupOf("bash", "ls")).toBe("ls")
    expect(groupOf("read", "/a/b/Foo.TS")).toBe(".ts")
    expect(groupOf("edit", "src/Makefile")).toBe("(no ext)")
    expect(groupOf("webfetch", "https://docs.x.dev/a?b=1")).toBe("docs.x.dev")
    expect(groupOf("subagent", "Fix the thing", "explore")).toBe("explore")
    expect(groupOf("grep", "foo")).toBe("grep")
    expect(extensionOf("a/.gitignore")).toBe("(no ext)")
  })
})

describe("estimateTokens", () => {
  test("the provider's tokens per character plus 64 per call", () => {
    expect(estimateTokens(0, 0.41)).toBe(64)
    expect(estimateTokens(1000, 0.41)).toBe(474)
    expect(estimateTokens(1000, 0.25)).toBe(314)
    expect(estimateTokens(-5, 0.41)).toBe(64)
  })
})

describe("redactSecrets", () => {
  test("masks token shapes and secret-named assignments", () => {
    const gh = `ghp_${"x".repeat(36)}`
    expect(redactSecrets(`curl -H "Authorization: Bearer abcdefghijkl" https://x`)).not.toContain(
      "abcdefghijkl",
    )
    expect(redactSecrets(`git clone https://u:${gh}@github.com/a/b`)).not.toContain(gh)
    expect(redactSecrets(`echo ${gh}`)).toBe("echo ***")
    expect(redactSecrets("API_KEY=abc123 pnpm test")).toBe("API_KEY=*** pnpm test")
    expect(redactSecrets("op run --token 'tok en' -- x")).toBe("op run --token *** -- x")
    expect(redactSecrets(`export OPENAI=sk-${"synthetic-".repeat(2)}payload`)).toBe(
      "export OPENAI=***",
    )
    expect(redactSecrets("git status --short")).toBe("git status --short")
    expect(redactSecrets("op read op://vault/item/field")).toBe("op read op://vault/item/field")
  })
  test("clipLabel", () => {
    expect(clipLabel("abcdef", 3)).toBe("abc…")
    expect(clipLabel("abc", 3)).toBe("abc")
  })
})

describe("rowLabel", () => {
  test("drops set-up before the command and keeps the first line", () => {
    expect(rowLabel("cd /a/b && export X=1; git status\nmore")).toBe("git status")
    expect(rowLabel("rg -n foo")).toBe("rg -n foo")
    expect(rowLabel("cd /only/this")).toBe("cd /only/this")
  })
})
