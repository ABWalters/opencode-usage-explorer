import { describe, expect, test } from "bun:test"
import { redactSecrets } from "../src/model/tools/redact.ts"

/**
 * One row per credential shape: the input, and what it must print as. The values are invented.
 * The last rows are text that must stay as it is, so the masks do not eat ordinary commands.
 */
const CASES: Array<[string, string, string]> = [
  ["json quoted key", '{"api_key": "abc123def456ghi"}', '{"api_key": ***}'],
  ["yaml key", "password: hunter2-long", "password: ***"],
  ["spaced assignment", 'client_secret = "s3cr3t-value"', "client_secret = ***"],
  ["env assignment", "GITHUB_TOKEN=abc123 pnpm test", "GITHUB_TOKEN=*** pnpm test"],
  ["curl basic auth", "curl -u alice:Passw0rd! https://x.test", "curl -u *** https://x.test"],
  [
    "curl user after a quote",
    'bash -c "curl -u alice:Passw0rd https://x"',
    'bash -c "curl -u *** https://x"',
  ],
  ["curl quoted user", 'curl -u "alice:Passw0rd" https://x', "curl -u *** https://x"],
  ["curl user with no colon", "curl -u alice https://x.test", "curl -u alice https://x.test"],
  ["sshpass", "sshpass -p hunter2 ssh box", "sshpass -p *** ssh box"],
  ["mysql glued -p", "mysql -pSecretPw db", "mysql -p*** db"],
  ["url token", "git clone https://ghp_user@host.test/x", "git clone https://***@host.test/x"],
  [
    "url password",
    "git clone https://me:pw123@host.test/x",
    "git clone https://me:***@host.test/x",
  ],
  ["db pat variable", "DB_PAT=abc123 run", "DB_PAT=*** run"],
  ["pwd variable", "NPM_PWD=p4ss run", "NPM_PWD=*** run"],
  ["dsn variable", "DATABASE_DSN=postgres://x run", "DATABASE_DSN=*** run"],
  ["flag with dashes", "tool --github-token abc123", "tool --github-token ***"],
  ["flag equals", "tool --password=pw123", "tool --password=***"],
  ["gitlab pat", "use glpat-abcdefghijklmnopqrstu", "use ***"],
  ["npm token", "NPM npm_abcdefghijklmnopqrstu", "NPM ***"],
  ["hugging face", "HF hf_abcdefghijklmnopqrst", "HF ***"],
  ["age key", "AGE-SECRET-KEY-1ABCDEFGHIJKLMNOPQRSTUVWX", "***"],
  ["stripe live key", "key sk_live_abcdefghijklmnop12", "key ***"],
  ["openai key", "key sk-abcdefghijklmnop123456", "key ***"],
  ["bearer header", "curl -H 'Authorization: Bearer abcdefgh1234'", "curl -H 'Authorization: ***'"],
  ["path is not a token", "cat PATH=/usr/bin", "cat PATH=/usr/bin"],
  ["author is not auth", "GIT_AUTHOR_NAME=Ada git commit", "GIT_AUTHOR_NAME=Ada git commit"],
  ["plain test command", "pnpm test --filter api", "pnpm test --filter api"],
]

describe("redactSecrets: each credential shape is masked, and ordinary text is kept", () => {
  for (const [name, input, expected] of CASES) {
    // covers: redact.shapes
    test(name, () => {
      expect(redactSecrets(input)).toBe(expected)
    })
  }
})
