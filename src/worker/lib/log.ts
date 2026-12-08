// One-line JSON logs and API-key redaction (spec §5.2). The repo, /api/snapshot and /api/health are public,
// so every log line and every stored `error` string goes through redact().
// Keys travel as a `key=` query parameter (UDOT, YouTube). redact() masks the parameter, plain or URL-encoded
// (a redirect Location or a Wayback URL can embed the original URL), and every key value fetchx has sent in
// this isolate (rememberSecret), so an upstream that echoes the key in a body or error text is masked too.

const KEY_RE = /\bkey=[^&\s"',;)<>]*/gi;
const ENC_KEY_RE = /\bkey%3D(?:[^%&\s"',;)<>]|%(?!26)[0-9A-F]{2})*/gi; // stops at %26 (an encoded '&')
const MIN_SECRET = 8; // shorter values would mask ordinary words
const secrets = new Set<string>();

/** Remember a secret value (and its URL-encoded form) so redact() masks it wherever it appears. */
export function rememberSecret(value: string | null | undefined): void {
  if (!value || value.length < MIN_SECRET) return;
  secrets.add(value);
  secrets.add(encodeURIComponent(value));
}

/** Replace every `key=<value>` (plain or URL-encoded) and every remembered secret with `***`. */
export function redact(s: string): string {
  let out = s.replace(KEY_RE, 'key=***').replace(ENC_KEY_RE, 'key%3D***');
  for (const v of secrets) if (out.includes(v)) out = out.split(v).join('***');
  return out;
}

/** Short, redacted message for an unknown thrown value. */
export function errorText(err: unknown, max = 300): string {
  const msg = err instanceof Error ? `${err.name === 'Error' ? '' : `${err.name}: `}${err.message}` : String(err);
  return redact(msg).slice(0, max);
}

/** console.log one JSON line (Workers Logs indexes it); string values are redacted. */
export function logLine(fields: Record<string, unknown>): void {
  console.log(redact(JSON.stringify(fields)));
}
