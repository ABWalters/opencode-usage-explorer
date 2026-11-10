/** Keeps secrets out of what the server sends and the GUI shows: a few well-known token shapes. */

const MASK = "***"

const PATTERNS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, MASK],
  // Credentials inside a URL: scheme://user:password@host
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:)[^/\s@]+@/gi, `$1${MASK}@`],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, `$1 ${MASK}`],
  // VAR=value or --flag value for names that read as secrets.
  [
    /(\b[A-Za-z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|AUTH|CREDENTIAL|PRIVATE_?KEY)[A-Za-z0-9_]*=)("[^"]*"|'[^']*'|[^\s"';&|]+)/gi,
    `$1${MASK}`,
  ],
  [
    /(--?(?:token|password|passwd|secret|api-?key|auth|bearer)[= ])("[^"]*"|'[^']*'|[^\s"';&|]+)/gi,
    `$1${MASK}`,
  ],
  [/(\bAuthorization:\s*)[^\n"']+/gi, `$1${MASK}`],
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, MASK],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, MASK],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, MASK],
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
