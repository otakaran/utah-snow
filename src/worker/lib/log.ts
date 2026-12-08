// One-line JSON logs and API-key redaction (spec §5.2). The repo, /api/snapshot and /api/health are public,
// so every log line and every stored `error` string goes through redact().
// Keys travel as a `key=` query parameter (UDOT, YouTube). redact() masks the parameter, plain or URL-encoded and
// also after an encoded '?' or '&' ('%3Fkey%3D…', '%26key%3D…', '%3Fkey=…': a redirect Location or a Wayback URL
// can embed the original URL), and every key value fetchx has sent in this isolate (rememberSecret), plus any
// 8+ character run of one from its start, so an upstream that echoes a key, whole or cut, is masked too.

const AT = String.raw`(?:\b|(?<=%3F|%26))key`; // %3Fkey has no word boundary before 'key'
const KEY_RE = new RegExp(`${AT}=[^&\\s"',;)<>]*`, 'gi');
const ENC_KEY_RE = new RegExp(`${AT}%3D(?:[^%&\\s"',;)<>]|%(?!26)[0-9A-F]{2})*`, 'gi'); // stops at %26 ('&')
const MIN_SECRET = 8; // shorter values (and shorter cut prefixes) would mask ordinary words
const secrets = new Set<string>();

/** Remember a secret value (and its URL-encoded form) so redact() masks it wherever it appears. */
export function rememberSecret(value: string | null | undefined): void {
  if (!value || value.length < MIN_SECRET) return;
  secrets.add(value);
  secrets.add(encodeURIComponent(value));
}

/** Mask every run of `s` that starts like `secret` for at least MIN_SECRET characters. */
function maskPrefixes(s: string, secret: string): string {
  const head = secret.slice(0, MIN_SECRET);
  let out = '';
  let from = 0;
  for (let i = s.indexOf(head); i >= 0; i = s.indexOf(head, from)) {
    let n = MIN_SECRET;
    while (n < secret.length && s[i + n] === secret[n]) n++;
    out += `${s.slice(from, i)}***`;
    from = i + n;
  }
  return out + s.slice(from);
}

/** Replace every `key=<value>` (plain or URL-encoded) and every remembered secret (or its 8+ char start) with `***`. */
export function redact(s: string): string {
  let out = s
    .replace(KEY_RE, (m) => `${m.slice(0, m.indexOf('=') + 1)}***`)
    .replace(ENC_KEY_RE, (m) => `${m.slice(0, m.toUpperCase().indexOf('%3D') + 3)}***`);
  for (const v of secrets) out = maskPrefixes(out, v);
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
