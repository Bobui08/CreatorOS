import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, toApiError, type ApiError } from './api.ts';
import { HELD_STATES } from './types.ts';

// ---------- app-wide context ----------
export interface ConfirmOptions {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** When set, a reason textarea is shown (prefilled with this value). */
  reason?: string;
}
export interface ConfirmResult {
  ok: boolean;
  reason: string;
}
export interface AppCtx {
  channelId: string | null;
  reportError: (e: unknown, context?: string) => void;
  confirm: (o: ConfirmOptions) => Promise<ConfirmResult>;
  /** Bumped after any successful mutation so views re-fetch. */
  refreshKey: number;
  bumpRefresh: () => void;
  notify: (msg: string) => void;
}
export const Ctx = createContext<AppCtx | null>(null);
export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('AppCtx missing');
  return c;
}

// ---------- visibility-aware data fetching ----------
export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden);
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}

export interface Resource<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload: () => void;
}

/**
 * GET `path` (null = idle). Re-fetches when path or refreshKey changes. With pollMs it polls while the tab is visible
 * and stops polling when the tab is hidden. Data is cleared when the path changes, so a different channel never shows
 * the previous channel's (stale) data.
 */
export function useResource<T>(path: string | null, opts: { pollMs?: number } = {}): Resource<T> {
  const { refreshKey } = useApp();
  const visible = usePageVisible();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const lastPath = useRef<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (lastPath.current !== path) {
      lastPath.current = path;
      setData(null);
      setError(null);
    }
    if (!path) return;
    const my = ++seq.current;
    setLoading(true);
    api
      .get<T>(path)
      .then((d) => {
        if (my !== seq.current) return;
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => {
        if (my !== seq.current) return;
        setError(toApiError(e));
      })
      .finally(() => {
        if (my === seq.current) setLoading(false);
      });
  }, [path, refreshKey, tick]);

  useEffect(() => {
    if (!path || !opts.pollMs || !visible) return;
    const t = window.setInterval(() => setTick((x) => x + 1), opts.pollMs);
    return () => window.clearInterval(t);
  }, [path, opts.pollMs, visible]);

  // Catch up immediately when the tab becomes visible again.
  const wasVisible = useRef(visible);
  useEffect(() => {
    if (visible && !wasVisible.current && opts.pollMs) setTick((x) => x + 1);
    wasVisible.current = visible;
  }, [visible, opts.pollMs]);

  const reload = useCallback(() => setTick((x) => x + 1), []);
  return { data, error, loading, reload };
}

/** Wrap a mutation: tracks busy state, routes errors to the global error banner, bumps refresh on success. */
export function useAction() {
  const { reportError, bumpRefresh } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async <T,>(key: string, fn: () => Promise<T>, context?: string): Promise<T | undefined> => {
      setBusy(key);
      try {
        const r = await fn();
        bumpRefresh();
        return r;
      } catch (e) {
        reportError(e, context ?? key);
        return undefined;
      } finally {
        setBusy(null);
      }
    },
    [reportError, bumpRefresh],
  );
  return { busy, run };
}

// ---------- presentational helpers ----------
export function ErrorBox({ error, testId = 'load-error', onRetry }: { error: ApiError; testId?: string; onRetry?: () => void }) {
  const b = error.body;
  return (
    <div className="error-box" role="alert" data-testid={testId}>
      <div className="error-head">
        <strong className="mono">{b.code}</strong>
        <span>{b.message}</span>
      </div>
      <div className="error-meta mono">
        {b.correlationId && <span>correlationId: {b.correlationId}</span>}
        {b.evidenceId && <span>evidenceId: {b.evidenceId}</span>}
        {b.state && <span>state: {b.state}</span>}
        <span>retryable: {String(b.retryable)}</span>
      </div>
      {b.details && b.details.length > 0 && (
        <ul className="error-details">
          {b.details.map((d, i) => (
            <li key={i} className="mono">{d}</li>
          ))}
        </ul>
      )}
      {onRetry && (
        <button type="button" className="btn btn-small" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      {label}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

/** Standard load/error/empty wrapper for a resource. */
export function ResourceView<T>({ res, isEmpty, emptyText, children, label }: { res: Resource<T>; isEmpty?: (d: T) => boolean; emptyText?: ReactNode; children: (d: T) => ReactNode; label?: string }) {
  if (res.error && !res.data) return <ErrorBox error={res.error} onRetry={res.reload} />;
  if (!res.data) return <Loading label={label} />;
  return (
    <>
      {res.error && <ErrorBox error={res.error} onRetry={res.reload} />}
      {isEmpty && isEmpty(res.data) ? <Empty>{emptyText ?? 'Nothing here yet.'}</Empty> : children(res.data)}
    </>
  );
}

const STATE_TONE: Record<string, string> = {
  QUEUED: 'info', RUNNING: 'accent', RETRYABLE: 'warn', SUCCEEDED: 'ok', WAITING_AGENT: 'warn', PAUSED: 'muted', CANCELLED: 'muted',
  WAITING_HUMAN: 'held', BLOCKED: 'held', RECONCILE_REQUIRED: 'held', MANUAL_REQUIRED: 'held', FAILED_FINAL: 'danger',
  // intents / plans / misc
  LOCAL_QUEUED: 'info', UPLOAD_STARTED: 'warn', UPLOAD_ACCEPTED: 'info', PROCESSING: 'info', REMOTE_SCHEDULED: 'accent', PUBLISHED: 'ok', MANUAL_DONE: 'ok',
  MISSED_SCHEDULE: 'danger', APPROVED: 'ok', DRAFT: 'muted', REVOKED: 'muted', PROPOSED: 'info', SUPERSEDED: 'muted', ACTIVE: 'ok', OPEN: 'danger', CLOSED: 'ok',
  // A3 planner readiness
  READY: 'ok', NOT_READY: 'warn',
};
export function StateChip({ state, testId }: { state: string; testId?: string }) {
  const tone = STATE_TONE[state] ?? 'muted';
  return (
    <span className={`chip chip-${tone}${HELD_STATES.has(state) ? ' chip-held' : ''}`} data-testid={testId}>
      {state}
    </span>
  );
}

export function Tag({ children, tone = 'muted', testId }: { children: ReactNode; tone?: 'muted' | 'warn' | 'accent' | 'danger' | 'info'; testId?: string }) {
  return (
    <span className={`tag tag-${tone}`} data-testid={testId}>
      {children}
    </span>
  );
}

export function Section({ title, actions, children, testId }: { title: ReactNode; actions?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section className="card" data-testid={testId}>
      <header className="card-head">
        <h2>{title}</h2>
        {actions && <div className="card-actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

export function NeedChannel() {
  return <Empty>Select a channel in the header (or create one in Channels) to see this view.</Empty>;
}

export const fmtTime = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
};
export const short = (s: string | null | undefined, n = 12) => (!s ? '—' : s.length > n ? `${s.slice(0, n)}…` : s);

// ---------- confirm modal ----------
export function ConfirmModal({ opts, onDone }: { opts: ConfirmOptions; onDone: (r: ConfirmResult) => void }) {
  const [reason, setReason] = useState(opts.reason ?? '');
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone({ ok: false, reason });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone, reason]);
  const needReason = opts.reason !== undefined;
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title" data-testid="confirm-dialog">
        <h2 id="confirm-title">{opts.title}</h2>
        <div className="modal-body">{opts.body}</div>
        {needReason && (
          <label className="field">
            <span>Reason (recorded in the audit log)</span>
            <textarea value={reason} maxLength={300} rows={3} onChange={(e) => setReason(e.target.value)} data-testid="confirm-reason" />
          </label>
        )}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={() => onDone({ ok: false, reason })} data-testid="confirm-cancel">
            Cancel
          </button>
          <button
            type="button"
            ref={okRef}
            className={`btn ${opts.danger ? 'btn-danger' : 'btn-primary'}`}
            disabled={needReason && !reason.trim()}
            onClick={() => onDone({ ok: true, reason: reason.trim() })}
            data-testid="confirm-ok"
          >
            {opts.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
