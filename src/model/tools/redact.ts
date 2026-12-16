/** Keeps secrets out of what the server sends and the GUI shows: a few well-known token shapes. */

const MASK = "***"

/** The value after `=` or a flag: a quoted string or a run of non-separator characters. */
const VALUE = `("[^"]*"|'[^']*'|[^\\s"';&|]+)`

/** Words that mark a name as a secret, matched inside a name (`GH_TOKEN`, `DB_PASSWORD`). */
const SECRET_WORD = "(?:TOKEN|SECRET|PASSWORD|PASSWD|API[_-]?KEY|CREDENTIAL|PRIVATE[_-]?KEY)"

const PATTERNS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, MASK],
  // Credentials inside a URL: scheme://user:password@host
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:)[^/\s@]+@/gi, `$1${MASK}@`],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, `$1 ${MASK}`],
  // VAR=value or --flag value. AUTH is a whole name segment only, so GIT_AUTHOR_* is kept.
  [new RegExp(`(\\b[A-Za-z0-9_]*${SECRET_WORD}[A-Za-z0-9_]*=)${VALUE}`, "gi"), `$1${MASK}`],
  [new RegExp(`(\\b(?:[A-Za-z0-9]+_)*AUTH(?:_[A-Za-z0-9]+)*=)${VALUE}`, "gi"), `$1${MASK}`],
  [new RegExp(`(--?(?:${SECRET_WORD}|auth|bearer)[= ])${VALUE}`, "gi"), `$1${MASK}`],
  // mysql and mariadb take the password glued to -p: -pSecret, -p'Secret'.
  [
    /(\b(?:mysql|mariadb|mysqldump)\b[^\n;&|]*?\s-p)(?!\s)("[^"]*"|'[^']*'|[^\s"';&|]+)/g,
    `$1${MASK}`,
  ],
  [/(\b(?:Authorization|Cookie|X-Api-Key):\s*)[^\n"']+/gi, `$1${MASK}`],
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, MASK],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, MASK],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, MASK],
  [/\bAIza[0-9A-Za-z_-]{35}/g, MASK],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, MASK],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, MASK],
]

/** Masks private keys, URL credentials, bearer tokens, `TOKEN=…` style assignments and common key shapes. */
export function redactSecrets(text: string): string {
  let out = text
  for (const [pattern, to] of PATTERNS) out = out.replace(pattern, to)
  return out
}

export const LABEL_MAX = 300

/** Cuts a label to `max` characters, with an ellipsis when something was left off. */
export function clipLabel(text: string, max = LABEL_MAX): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}
