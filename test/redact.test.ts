import { describe, expect, test } from "bun:test"
import { redactSecrets } from "../src/model/tools/redact.ts"

const x = (n: number) => "x".repeat(n)

describe("redactSecrets: headers", () => {
  test("x-api-key and Cookie header values are masked", () => {
    expect(redactSecrets(`curl -H "x-api-key: ${x(6)}" https://x`)).toBe(
      'curl -H "x-api-key: ***" https://x',
    )
    expect(redactSecrets(`curl -H 'X-Api-Key: ${x(6)}' https://x`)).toBe(
      "curl -H 'X-Api-Key: ***' https://x",
    )
    expect(redactSecrets(`curl -H 'Cookie: sid=${x(8)}; theme=dark' https://x`)).toBe(
      "curl -H 'Cookie: ***' https://x",
    )
  })

  test("Authorization: Basic and Bearer values are masked", () => {
    expect(redactSecrets(`curl -H "Authorization: Basic dXNlcjpwYXNz" x`)).toBe(
      'curl -H "Authorization: ***" x',
    )
    expect(redactSecrets(`curl -H "Authorization: Bearer ${x(12)}" x`)).toBe(
      'curl -H "Authorization: ***" x',
    )
  })
})

describe("redactSecrets: mysql password flags", () => {
  test("-p attached to the value is masked, the user flag is kept", () => {
    expect(redactSecrets(`mysql -u root -pSecretPw db`)).toBe("mysql -u root -p*** db")
    expect(redactSecrets(`mysql -p'Sec ret' db`)).toBe("mysql -p*** db")
  })

  test("--password= and --password value are masked", () => {
    expect(redactSecrets("mysql --password=SecretPw db")).toBe("mysql --password=*** db")
    expect(redactSecrets("mysql --password SecretPw db")).toBe("mysql --password *** db")
  })

  test("a bare -p prompt and other commands' -p flags are left alone", () => {
    expect(redactSecrets("mysql -u root -p")).toBe("mysql -u root -p")
    expect(redactSecrets("mysql -p db")).toBe("mysql -p db")
    expect(redactSecrets("pnpm -p 3000 dev")).toBe("pnpm -p 3000 dev")
  })
})

describe("redactSecrets: key shapes", () => {
  test("Google API keys", () => {
    expect(redactSecrets(`curl "https://x?key=AIza${x(35)}"`)).not.toContain("AIza")
    expect(redactSecrets(`echo AIza${x(35)} end`)).toBe("echo *** end")
  })

  test("AWS access key ids and secret access keys", () => {
    expect(redactSecrets(`echo AKIA${"X".repeat(16)} x`)).toBe("echo *** x")
    expect(redactSecrets(`echo ASIA${"X".repeat(16)} x`)).toBe("echo *** x")
    expect(redactSecrets("aws_secret_access_key=abcdefghijklmnop aws s3 ls")).toBe(
      "aws_secret_access_key=*** aws s3 ls",
    )
  })

  test("JWTs", () => {
    expect(redactSecrets("jwt eyJhbGciOiJI.eyJzdWIiOiIx.SflKxwRJSMeKKF2 x")).toBe("jwt *** x")
  })

  test("GitHub, Slack, sk- and npm tokens", () => {
    expect(redactSecrets(`echo github_pat_${x(30)}`)).toBe("echo ***")
    expect(redactSecrets(`echo xoxb-1234567890-abc`)).toBe("echo ***")
    expect(redactSecrets(`echo sk-${x(20)}`)).toBe("echo ***")
    expect(redactSecrets("npm config set //registry.npmjs.org/:_authToken=abcdef12")).toBe(
      "npm config set //registry.npmjs.org/:_authToken=***",
    )
  })

  test("URL credentials keep the user name and mask the password", () => {
    expect(redactSecrets("curl https://user:pass@host.com/x")).toBe(
      "curl https://user:***@host.com/x",
    )
  })
})

describe("redactSecrets: assignments and flags", () => {
  test("--token and --password flags are masked", () => {
    expect(redactSecrets("curl --token abcdef12 x")).toBe("curl --token *** x")
    expect(redactSecrets("op run --password abcdef12 x")).toBe("op run --password *** x")
  })

  test("AUTH matches only as a whole name segment", () => {
    expect(redactSecrets("AUTH_TOKEN=abc x")).toBe("AUTH_TOKEN=*** x")
    expect(redactSecrets("BASIC_AUTH=abc x")).toBe("BASIC_AUTH=*** x")
    expect(redactSecrets("X_AUTH=abc x")).toBe("X_AUTH=*** x")
    expect(redactSecrets("AUTH=abc x")).toBe("AUTH=*** x")
  })

  test("git author variables are not redacted", () => {
    expect(redactSecrets("GIT_AUTHOR_DATE=2026-12-16 git commit")).toBe(
      "GIT_AUTHOR_DATE=2026-12-16 git commit",
    )
    expect(redactSecrets("AUTHOR=bob x")).toBe("AUTHOR=bob x")
    expect(redactSecrets("GIT_AUTHOR_NAME=bob x")).toBe("GIT_AUTHOR_NAME=bob x")
  })
})
