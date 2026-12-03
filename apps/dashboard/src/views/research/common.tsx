import type { ReactNode } from 'react';

/** Shared presentational helpers for the Market Research view. All source-derived text is rendered as React text only. */

export const ACTIVE_JOB_STATES: ReadonlySet<string> = new Set(['QUEUED', 'RUNNING', 'RETRYABLE']);

type Tone = 'ok' | 'info' | 'accent' | 'warn' | 'muted' | 'held' | 'danger';
const TONES: Record<string, Tone> = {
  // sources
  AVAILABLE: 'ok', PARTIAL: 'warn', RATE_LIMITED: 'warn', AUTH_REQUIRED: 'held', POLICY_BLOCKED: 'danger', UNAVAILABLE: 'muted', NOT_RUN: 'muted',
  // imports
  PREVIEWED: 'info', COMMIT_QUEUED: 'warn', COMMITTED: 'ok', REJECTED: 'danger',
  // jobs
  QUEUED: 'info', RUNNING: 'accent', RETRYABLE: 'warn', SUCCEEDED: 'ok', FAILED_FINAL: 'danger', CANCELLED: 'muted', BLOCKED: 'held',
  // freshness
  FRESH: 'ok', STALE: 'warn', UNKNOWN: 'muted',
  // priority
  HIGH_PRIORITY: 'ok', RESEARCH_MORE: 'info', LOW_PRIORITY: 'muted', HOLD: 'held', NO_SCORE: 'muted',
  // confidence
  HIGH: 'ok', MEDIUM: 'info', LOW: 'warn', NONE: 'muted', EXPLORATORY: 'warn', INSUFFICIENT: 'muted',
  // review
  UNREVIEWED: 'muted', OWNER_LIKED: 'ok', OWNER_REJECTED: 'danger', OWNER_HOLD: 'held',
  // claims
  SUPPORTED: 'ok', CONFLICT: 'danger', CHANGED_OVER_TIME: 'warn', SINGLE_SOURCE: 'info', EVIDENCED: 'ok', INFERENCE: 'info', HYPOTHESIS: 'warn',
  // trend direction
  UP: 'ok', DOWN: 'warn', FLAT: 'muted',
  // region meaning
  MEASURED: 'ok', TARGET: 'warn',
};

export function RChip({ value, testId, title }: { value: string; testId?: string; title?: string }) {
  const tone = TONES[value] ?? 'muted';
  return (
    <span className={`chip chip-${tone}`} data-testid={testId} title={title}>
      {value}
    </span>
  );
}

/** A value that is not known. Never rendered as 0. */
export function Unavailable({ reason }: { reason?: string | null }) {
  return (
    <span className="r-null" data-testid="research-null">
      unavailable — {reason && reason.trim() ? reason : 'no reason recorded'}
    </span>
  );
}

/** Render a number, or "unavailable — reason" when it is null. */
export function Num({ value, reason, digits = 2, suffix = '' }: { value: number | null | undefined; reason?: string | null; digits?: number; suffix?: string }) {
  if (value === null || value === undefined || !Number.isFinite(value)) return <Unavailable reason={reason} />;
  return (
    <>
      {fmtNum(value, digits)}
      {suffix}
    </>
  );
}

export const fmtNum = (n: number, digits = 2) => (Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: digits }));
export const pct = (x: number, digits = 0) => `${(x * 100).toFixed(digits)}%`;

export function REmpty({ children }: { children: ReactNode }) {
  return (
    <div className="empty" data-testid="research-empty">
      {children}
    </div>
  );
}

export function Note({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p className="r-note" data-testid={testId}>
      {children}
    </p>
  );
}

/** Host + path of an http(s) URL, truncated. Null for anything else. */
export function safeLinkParts(url: string | null | undefined, max = 60): { href: string; text: string } | null {
  if (!url || !(url.startsWith('https://') || url.startsWith('http://'))) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const t = `${u.hostname}${u.pathname === '/' ? '' : u.pathname}`;
    return { href: u.toString(), text: t.length > max ? `${t.slice(0, max - 1)}…` : t };
  } catch {
    return null;
  }
}

/** External link only for http(s); text is host+path. Anything else is shown as inert text. */
export function SafeLink({ url, max }: { url: string | null | undefined; max?: number }) {
  const p = safeLinkParts(url, max);
  if (!p) return url ? <span className="muted small">(link not shown: not http/https)</span> : <span className="muted">—</span>;
  return (
    <a href={p.href} target="_blank" rel="noopener noreferrer nofollow" className="r-link">
      {p.text}
    </a>
  );
}

/** Trigger a local Blob download (no network). */
export function downloadBlob(content: string, filename: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const safeFileName = (s: string) => s.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
