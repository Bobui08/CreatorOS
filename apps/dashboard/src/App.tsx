import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, setCsrf, setUnauthenticatedHandler, toApiError, type ApiError } from './api.ts';
import type { Channel, EmergencyStopResult, Health, Session } from './types.ts';
import { ConfirmModal, Ctx, ErrorBox, Loading, StateChip, fmtTime, useApp, useResource, type AppCtx, type ConfirmOptions, type ConfirmResult } from './ui.tsx';
import { OverviewView } from './views/Overview.tsx';
import { ChannelsView } from './views/Channels.tsx';
import { CalendarView } from './views/Calendar.tsx';
import { ReviewView } from './views/Review.tsx';
import { JobsView } from './views/Jobs.tsx';
import { AgentsView } from './views/Agents.tsx';
import { SettingsView } from './views/Settings.tsx';
import { ResearchView } from './views/Research.tsx';
import { ProductionView } from './views/Production.tsx';

const VIEWS = [
  { id: 'overview', label: 'Overview' },
  { id: 'channels', label: 'Channels' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'review', label: 'Review' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'research', label: 'Market Research' },
  { id: 'production', label: 'Production (A4)' },
  { id: 'agents', label: 'Agent Health' },
  { id: 'settings', label: 'Settings' },
] as const;
type ViewId = (typeof VIEWS)[number]['id'];

const viewFromHash = (): ViewId => {
  const h = window.location.hash.replace(/^#\/?/, '');
  return (VIEWS.find((v) => v.id === h)?.id ?? 'overview') as ViewId;
};

const CH_KEY = 'wr.selectedChannel';
const readStored = () => {
  try {
    return window.localStorage.getItem(CH_KEY);
  } catch {
    return null;
  }
};
const writeStored = (v: string) => {
  try {
    window.localStorage.setItem(CH_KEY, v);
  } catch {
    /* storage unavailable: selection just isn't remembered */
  }
};

export function App() {
  const [session, setSession] = useState<'checking' | 'out' | 'in'>('checking');
  const [sessionError, setSessionError] = useState<ApiError | null>(null);

  const check = useCallback(() => {
    setSessionError(null);
    api
      .get<Session>('/api/session')
      .then((s) => {
        if (s.authenticated && s.csrfToken) {
          setCsrf(s.csrfToken);
          setSession('in');
        } else {
          setCsrf(null);
          setSession('out');
        }
      })
      .catch((e: unknown) => {
        setSessionError(toApiError(e));
        setSession('out');
      });
  }, []);

  useEffect(() => {
    check();
    setUnauthenticatedHandler(() => {
      setCsrf(null);
      setSession('out');
    });
    return () => setUnauthenticatedHandler(null);
  }, [check]);

  if (session === 'checking') {
    return (
      <div className="center-screen">
        <Loading label="Checking session…" />
      </div>
    );
  }
  if (session === 'out') return <Login onIn={() => setSession('in')} initialError={sessionError} />;
  return <Shell onLogout={() => setSession('out')} />;
}

function Login({ onIn, initialError }: { onIn: () => void; initialError: ApiError | null }) {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(initialError);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ csrfToken: string }>('/api/session', { loginToken: token.trim() });
      setCsrf(r.csrfToken);
      setToken('');
      onIn();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="center-screen">
      <form className="card login" onSubmit={submit}>
        <div className="brand-row">
          <span className="brand">WR Studio</span>
          <ModeBadge />
        </div>
        <h1>Owner sign-in</h1>
        <p className="muted">
          Paste the login token from <code>&lt;dataDir&gt;/run/login.token</code>. A new token is written each time the server starts (default data dir: <code>.wr-data</code>).
        </p>
        <label className="field">
          <span>Login token</span>
          <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} data-testid="login-token" required minLength={10} />
        </label>
        {error && <ErrorBox error={error} testId="error-banner" />}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || token.trim().length < 10} data-testid="login-submit">
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

function ModeBadge() {
  return (
    <span className="mode-badge" data-testid="mode-badge" title="A1 runs in simulation only">
      SIMULATION MODE — no real posting, no live agents, $0 budget
    </span>
  );
}

interface GlobalError {
  id: number;
  context: string;
  error: ApiError;
}

function Shell({ onLogout }: { onLogout: () => void }) {
  const [view, setView] = useState<ViewId>(viewFromHash);
  const [refreshKey, setRefreshKey] = useState(0);
  const [errors, setErrors] = useState<GlobalError[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [pending, setPending] = useState<{ opts: ConfirmOptions; resolve: (r: ConfirmResult) => void } | null>(null);
  const [channelId, setChannelId] = useState<string | null>(readStored);
  const [estop, setEstop] = useState<EmergencyStopResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const on = () => setView(viewFromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const reportError = useCallback((e: unknown, context = 'request') => {
    const error = toApiError(e);
    setErrors((xs) => [{ id: Date.now() + Math.random(), context, error }, ...xs].slice(0, 5));
  }, []);
  const confirm = useCallback((opts: ConfirmOptions) => new Promise<ConfirmResult>((resolve) => setPending({ opts, resolve })), []);
  const bumpRefresh = useCallback(() => setRefreshKey((k) => k + 1), []);
  const ctx: AppCtx = useMemo(() => ({ channelId, reportError, confirm, refreshKey, bumpRefresh, notify: setToast }), [channelId, reportError, confirm, refreshKey, bumpRefresh]);

  return (
    <Ctx.Provider value={ctx}>
      <ShellInner
        view={view}
        setView={(v) => {
          window.location.hash = `/${v}`;
          setView(v);
        }}
        channelId={channelId}
        setChannelId={(id) => {
          setChannelId(id);
          if (id) writeStored(id);
        }}
        errors={errors}
        dismissError={(id) => setErrors((xs) => xs.filter((x) => x.id !== id))}
        estop={estop}
        setEstop={setEstop}
        busy={busy}
        setBusy={setBusy}
        onLogout={onLogout}
      />
      {toast && (
        <div className="toast" role="status" data-testid="toast">
          {toast}
        </div>
      )}
      {pending && (
        <ConfirmModal
          opts={pending.opts}
          onDone={(r) => {
            pending.resolve(r);
            setPending(null);
          }}
        />
      )}
    </Ctx.Provider>
  );
}

function ShellInner(p: {
  view: ViewId;
  setView: (v: ViewId) => void;
  channelId: string | null;
  setChannelId: (id: string | null) => void;
  errors: GlobalError[];
  dismissError: (id: number) => void;
  estop: EmergencyStopResult | null;
  setEstop: (r: EmergencyStopResult | null) => void;
  busy: string | null;
  setBusy: (b: string | null) => void;
  onLogout: () => void;
}) {
  const app = useApp();
  const health = useResource<Health>('/api/health', { pollMs: 5000 });
  const channels = useResource<Channel[]>('/api/channels');
  const { channelId, setChannelId } = p;

  // A channel just created in the UI is selected before the channel list has been re-fetched. Remember which list was
  // current at that moment so the validity check below does not snap the selection back to the first channel.
  const pendingSelection = useRef<{ id: string; staleList: Channel[] | null } | null>(null);
  const selectCreated = (id: string) => {
    pendingSelection.current = { id, staleList: channels.data };
    setChannelId(id);
  };

  // Keep the selection valid: never point at a channel that no longer exists; default to the first one.
  useEffect(() => {
    if (!channels.data) return;
    const pending = pendingSelection.current;
    if (pending) {
      if (channelId === pending.id && channels.data === pending.staleList) return; // refreshed list not here yet
      pendingSelection.current = null;
    }
    if (channels.data.length === 0) {
      if (channelId !== null) setChannelId(null);
      return;
    }
    if (!channelId || !channels.data.some((c) => c.id === channelId)) setChannelId(channels.data[0]!.id);
  }, [channels.data, channelId, setChannelId]);

  const host = health.data?.host;
  const mutate = async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    p.setBusy(key);
    try {
      const r = await fn();
      app.bumpRefresh();
      return r;
    } catch (e) {
      app.reportError(e, key);
      return undefined;
    } finally {
      p.setBusy(null);
    }
  };

  const togglePause = async () => {
    if (!host) return;
    const paused = !host.globalPause;
    const r = await mutate('system pause', () => api.post('/api/system/pause', { paused }));
    if (r) app.notify(paused ? 'System paused: no new work is claimed.' : 'System resumed.');
  };
  const emergency = async () => {
    if (!host) return;
    if (host.emergencyStop) {
      const c = await app.confirm({ title: 'Clear emergency stop?', body: <p>New work may start again (still simulation only).</p>, confirmLabel: 'Clear emergency stop' });
      if (!c.ok) return;
      const r = await mutate('emergency stop clear', () => api.post<EmergencyStopResult>('/api/system/emergency-stop', { on: false }));
      if (r) p.setEstop(null);
      return;
    }
    const c = await app.confirm({
      title: 'Engage EMERGENCY STOP?',
      body: (
        <p>
          Blocks every new job claim and every pre-call publish check until cleared. It cannot cancel schedules a platform already accepted (in A1 those are SIMULATED only).
        </p>
      ),
      confirmLabel: 'Engage emergency stop',
      danger: true,
      reason: 'owner emergency stop',
    });
    if (!c.ok) return;
    const r = await mutate('emergency stop', () => api.post<EmergencyStopResult>('/api/system/emergency-stop', { on: true, reason: c.reason }));
    if (r) p.setEstop(r);
  };
  const logout = async () => {
    try {
      await api.post('/api/session/logout', {});
    } catch (e) {
      app.reportError(e, 'logout');
      return;
    }
    setCsrf(null);
    p.onLogout();
  };

  const view = (() => {
    switch (p.view) {
      case 'overview': return <OverviewView />;
      case 'channels': return <ChannelsView channels={channels} onCreated={selectCreated} />;
      case 'calendar': return <CalendarView />;
      case 'review': return <ReviewView goJobs={() => p.setView('jobs')} />;
      case 'jobs': return <JobsView />;
      case 'research': return <ResearchView />;
      case 'production': return <ProductionView />;
      case 'agents': return <AgentsView />;
      case 'settings': return <SettingsView />;
    }
  })();

  return (
    <div className="layout">
      <header className="topbar">
        <div className="topbar-row">
          <span className="brand">WR Studio</span>
          <ModeBadge />
          <button type="button" className="btn btn-ghost btn-small logout" onClick={logout} data-testid="logout">
            Sign out
          </button>
        </div>
        <div className="topbar-row topbar-controls">
          <div className="host-status" data-testid="host-status" aria-live="polite">
            {host ? (
              <>
                <span className="host-item" data-testid="header-workspace">
                  workspace <span className="mono">{health.data?.workspaceId}</span>
                </span>
                <span className="chip chip-muted" data-testid="header-live-publishing" title="A1 is simulation-only: nothing is sent to any real platform">
                  LIVE PUBLISHING: {health.data?.livePublishing ? 'ON' : 'DISABLED'}
                </span>
                <span className="host-item">
                  host <StateChip state={host.activationState} testId="host-activation" />
                </span>
                <span className="host-item">
                  <span className={`chip ${host.globalPause ? 'chip-warn' : 'chip-ok'}`} data-testid="host-pause">{host.globalPause ? 'PAUSED' : 'RUNNING'}</span>
                </span>
                {host.emergencyStop && (
                  <span className="chip chip-danger chip-held" data-testid="host-estop">
                    EMERGENCY STOP
                  </span>
                )}
              </>
            ) : health.error ? (
              <span className="chip chip-danger" title={health.error.message}>host status unavailable ({health.error.code})</span>
            ) : (
              <span className="muted">host…</span>
            )}
          </div>
          <label className="channel-select">
            <span className="sr-only">Channel</span>
            <select value={channelId ?? ''} onChange={(e) => setChannelId(e.target.value || null)} data-testid="channel-select" disabled={!channels.data || channels.data.length === 0}>
              {!channels.data && <option value="">Loading channels…</option>}
              {channels.data && channels.data.length === 0 && <option value="">No channels yet</option>}
              {channels.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.paused ? ' (paused)' : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="system-buttons">
            <button type="button" className="btn" onClick={togglePause} disabled={!host || p.busy !== null} data-testid="system-pause">
              {host?.globalPause ? 'Resume system' : 'Pause system'}
            </button>
            <button type="button" className={`btn ${host?.emergencyStop ? '' : 'btn-danger'}`} onClick={emergency} disabled={!host || p.busy !== null} data-testid="emergency-stop">
              {host?.emergencyStop ? 'Clear E-stop' : 'Emergency stop'}
            </button>
          </div>
        </div>
      </header>

      <nav className="nav" aria-label="Main">
        {VIEWS.map((v) => (
          <a
            key={v.id}
            href={`#/${v.id}`}
            className={`nav-item${p.view === v.id ? ' active' : ''}`}
            aria-current={p.view === v.id ? 'page' : undefined}
            data-testid={`nav-${v.id}`}
            onClick={(e) => {
              e.preventDefault();
              p.setView(v.id);
            }}
          >
            {v.label}
          </a>
        ))}
      </nav>

      <main className="main">
        {p.errors.length > 0 && (
          <div className="error-banner" role="alert" data-testid="error-banner">
            {p.errors.map((e) => (
              <div key={e.id} className="error-banner-item">
                <div className="error-banner-text">
                  <span className="muted">{e.context} failed:</span> <strong className="mono">{e.error.body.code}</strong> {e.error.body.message}
                  <div className="error-meta mono">
                    {e.error.body.correlationId && <span>correlationId: {e.error.body.correlationId}</span>}
                    {e.error.body.state && <span>state: {e.error.body.state}</span>}
                    {e.error.body.details?.map((d, i) => <span key={i}>{d}</span>)}
                  </div>
                </div>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => p.dismissError(e.id)} aria-label="Dismiss error">
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        )}
        {host?.emergencyStop && (
          <div className="banner banner-danger" data-testid="estop-banner">
            EMERGENCY STOP is active{p.estop?.host.emergencyReason ? `: ${p.estop.host.emergencyReason}` : ''}. No new work starts until it is cleared.
          </div>
        )}
        {p.estop && (
          <div className="banner banner-warn" data-testid="estop-result">
            <div>
              <strong>Remote schedules still live after emergency stop ({p.estop.remoteSchedulesStillLive.length})</strong> — {p.estop.note}
            </div>
            {p.estop.remoteSchedulesStillLive.length === 0 ? (
              <div className="muted">None.</div>
            ) : (
              <ul className="plain-list">
                {p.estop.remoteSchedulesStillLive.map((r) => (
                  <li key={r.id} className="mono">
                    [SIMULATED] {r.channel_id} / {r.destination} — remote {r.remote_id} at {fmtTime(r.remote_scheduled_for)}
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="btn btn-small" onClick={() => p.setEstop(null)}>
              Dismiss
            </button>
          </div>
        )}
        {channels.error && <ErrorBox error={channels.error} onRetry={channels.reload} />}
        {view}
      </main>
    </div>
  );
}
