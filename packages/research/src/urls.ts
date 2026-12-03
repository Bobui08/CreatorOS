import { AppError } from '@wr/contracts';

const TRACKING = /^(utm_[a-z]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|si|ref_src|_hsenc|_hsmi|yclid)$/i;

/**
 * Canonical, display-safe URL for stored evidence: http/https only, no credentials, lower-case host, no fragment,
 * tracking parameters removed, meaningful parameters kept (sorted). Anything else is rejected (never "fixed").
 * Canonicalizing does NOT make a URL fetchable: automated fetch goes through safeFetch's allowlist.
 */
export function canonicalUrl(raw: string): string {
  const s = raw.trim();
  if (s.length === 0 || s.length > 600) throw new AppError('VALIDATION_FAILED', 'URL empty or longer than 600 chars');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\s]/.test(s)) throw new AppError('VALIDATION_FAILED', 'URL contains whitespace or control characters');
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new AppError('VALIDATION_FAILED', 'URL is not absolute/parseable');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new AppError('VALIDATION_FAILED', `unsafe URL scheme ${u.protocol}`);
  if (u.username || u.password) throw new AppError('VALIDATION_FAILED', 'URL must not carry credentials');
  if (!u.hostname) throw new AppError('VALIDATION_FAILED', 'URL has no host');
  u.hash = '';
  const kept = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  u.search = '';
  for (const [k, v] of kept) u.searchParams.append(k, v);
  u.hostname = u.hostname.toLowerCase();
  if ((u.protocol === 'https:' && u.port === '443') || (u.protocol === 'http:' && u.port === '80')) u.port = '';
  return u.toString();
}

/** Safe link text for UI/export (host + path, truncated). Never rendered as HTML. */
export function linkText(url: string, max = 80): string {
  try {
    const u = new URL(url);
    const t = `${u.hostname}${u.pathname === '/' ? '' : u.pathname}`;
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
  } catch {
    return '(invalid url)';
  }
}
