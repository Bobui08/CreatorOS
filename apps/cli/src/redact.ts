/**
 * A6 CR-A6-08: the publisher's single output choke point masks credential-shaped text before anything reaches stdout
 * (and from there the owner's console, logs or a screenshot). Error messages from fetch, OAuth token endpoints or the
 * upload session can echo a token, a code or an upload_id; they are masked here whatever their origin. No imports, so it
 * is safe to load from the publisher entry. Hashes (64 hex) and the consent URL's public fields are left intact.
 */
const RULES: Array<[RegExp, string]> = [
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 <redacted>'],
  [/\bya29\.[A-Za-z0-9._-]+/g, 'ya29.<redacted>'],
  [/\b1\/\/[A-Za-z0-9._-]{8,}/g, '1//<redacted>'],
  [/\bGOCSPX-[A-Za-z0-9_-]+/g, 'GOCSPX-<redacted>'],
  [/\b(AIza|sk-|ghp_|gho_|xox[abp]-)[A-Za-z0-9_-]{8,}/g, '$1<redacted>'],
  // key=value / "key": "value" pairs (query strings, form bodies, JSON error bodies)
  [/(?<![A-Za-z_])((?:access_token|refresh_token|id_token|client_secret|code|upload_id|api_key|apikey|password|assertion|authorization)["']?\s*[:=]\s*["']?)(?!Bearer\b|Basic\b|<redacted>)[^"'&\s,;}]{3,}/gi, '$1<redacted>'],
];

export function redactSecrets(s: string): string {
  let t = s;
  for (const [re, to] of RULES) t = t.replace(re, to);
  return t;
}

/** Recursively masks every string value (keys are fixed code, never data). */
export function redactDeep<T>(o: T): T {
  if (typeof o === 'string') return redactSecrets(o) as T;
  if (Array.isArray(o)) return o.map((x) => redactDeep(x)) as T;
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o as Record<string, unknown>).map(([k, v]) => [k, redactDeep(v)])) as T;
  return o;
}
