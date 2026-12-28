/**
 * Keeps secrets out of what the server sends and the GUI shows. One redactor serves every text the
 * CLI prints: tool inputs, labels, errors, paths and message text. A pattern here is a shape that
 * a credential takes; a secret outside every shape is not caught, so each new shape needs a case in
 * `test/redact.test.ts`.
 */

const MASK = "***"

/** The value after `=`, `:` or a flag: a quoted string or a run of non-separator characters. */
const VALUE = `("[^"]*"|'[^']*'|[^\\s"';&|]+)`

/** Words that mark a name as a secret, matched inside a name (`GH_TOKEN`, `DB_PASSWORD`). */
const SECRET_WORD = "(?:TOKEN|SECRET|PASSWORD|PASSWD|API[_-]?KEY|CREDENTIAL|PRIVATE[_-]?KEY)"

/** A name that is a whole segment: `DB_PAT`, `PAT`, `REPO_PWD_X`. `PATH` does not match. */
const SEGMENT_WORD = "(?:PAT|PWD|DSN)"

/** A key, optionally quoted (JSON), then `=` or `:` with any spacing, then the value. */
const ASSIGN = `["']?\\s*[:=]\\s*`

const PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, MASK],
  // Credentials inside a URL: scheme://user:password@host, and scheme://token@host.
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:)[^/\s@]+@/gi, `$1${MASK}@`],
  [/(\b[a-z][a-z0-9+.-]*:\/\/)(?![^/\s@]*:)[^/\s:@]+@/gi, `$1${MASK}@`],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, `$1 ${MASK}`],
  // curl -u user:password and --user user:password: the whole value, when it holds a colon. The
  // flag may follow a quote (inside `bash -c "…"`), and the value may be quoted itself.
  [
    /((?<![\w-])(?:-u|--user)(?:\s+|=))(?=("[^"]*:|'[^']*:|[^\s"'=]*:))("[^"]*"|'[^']*'|[^\s"']+)/g,
    `$1${MASK}`,
  ],
  // sshpass -p secret: the password follows -p after the command name.
  [/(\bsshpass\b[^\n;&|]*?\s-p\s*)(?!\s)("[^"]*"|'[^']*'|[^\s"';&|]+)/g, `$1${MASK}`],
  // mysql and mariadb take the password glued to -p: -pSecret, -p'Secret'.
  [
    /(\b(?:mysql|mariadb|mysqldump)\b[^\n;&|]*?\s-p)(?!\s)("[^"]*"|'[^']*'|[^\s"';&|]+)/g,
    `$1${MASK}`,
  ],
  // TOKEN=…, "api_key": "…", password: …, client_secret = "…" (any spacing, quoted or not).
  [new RegExp(`(\\b[A-Za-z0-9_]*${SECRET_WORD}[A-Za-z0-9_]*${ASSIGN})${VALUE}`, "gi"), `$1${MASK}`],
  // DB_PAT=…, NPM_PWD=…, DATABASE_DSN=…: the word is a whole segment of the name.
  [
    new RegExp(`(\\b(?:[A-Za-z0-9]+_)*${SEGMENT_WORD}(?:_[A-Za-z0-9]+)*${ASSIGN})${VALUE}`, "gi"),
    `$1${MASK}`,
  ],
  // AUTH is a whole name segment only, so GIT_AUTHOR_* is kept.
  [new RegExp(`(\\b(?:[A-Za-z0-9]+_)*AUTH(?:_[A-Za-z0-9]+)*${ASSIGN})${VALUE}`, "gi"), `$1${MASK}`],
  // Flags: --token VALUE, --github-token=VALUE, --password VALUE.
  [
    new RegExp(`(--?[A-Za-z0-9-]*${SECRET_WORD}[A-Za-z0-9-]*(?:=|\\s+))${VALUE}`, "gi"),
    `$1${MASK}`,
  ],
  [new RegExp(`(--?(?:auth|bearer)(?:=|\\s+))${VALUE}`, "gi"), `$1${MASK}`],
  [/(\b(?:Authorization|Cookie|X-Api-Key):\s*)[^\n"']+/gi, `$1${MASK}`],
  [/\b(?:sk|pk|rk)[-_](?:(?:live|test)_)?[A-Za-z0-9_-]{16,}/g, MASK],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, MASK],
  [/\bglpat-[A-Za-z0-9_-]{20,}/g, MASK],
  [/\bnpm_[A-Za-z0-9]{20,}/g, MASK],
  [/\bhf_[A-Za-z0-9]{20,}/g, MASK],
  [/\bAGE-SECRET-KEY-1[A-Z0-9]{20,}/g, MASK],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, MASK],
  [/\bAIza[0-9A-Za-z_-]{35}/g, MASK],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, MASK],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, MASK],
]

/** Masks private keys, URL credentials, bearer tokens, assignments and flags, and common key shapes. */
export function redactSecrets(text: string): string {
  let out = text
  for (const [pattern, to] of PATTERNS) {
    out = out.replace(pattern, to)
  }
  return out
}
