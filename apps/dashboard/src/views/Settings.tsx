import { api } from '../api.ts';
import type { AuditEvent, BudgetSummary, EmergencyStopResult, Settings } from '../types.ts';
import { ResourceView, Section, StateChip, Tag, fmtTime, useAction, useApp, useResource } from '../ui.tsx';
import { BudgetBlock } from './Overview.tsx';

const detail = (s: string) => {
  try {
    const o = JSON.parse(s) as Record<string, unknown>;
    return Object.keys(o)
      .map((k) => `${k}=${typeof o[k] === 'object' ? JSON.stringify(o[k]) : String(o[k])}`)
      .join(' · ');
  } catch {
    return s;
  }
};

/** Capabilities that exist in the roadmap but are deliberately unavailable in A1; each says why. */
const FUTURE_ACTIONS: Array<{ id: string; label: string; reason: string }> = [
  { id: 'live-publishing', label: 'Enable live publishing', reason: 'A1 is simulation-only: nothing is sent to any real platform. Live publishing needs verified platform accounts (later phase).' },
  { id: 'live-agents', label: 'Enable live agents', reason: 'Live agent adapters are disabled in A1; only fixture providers run, at $0.' },
  { id: 'connect-account', label: 'Connect real platform account', reason: 'No real platform binding exists in A1; channel accounts are owner-declared UNVERIFIED placeholders.' },
  { id: 'budget', label: 'Raise budget above $0', reason: 'Budget is fixed at $0 in A1; any metered spend halts dispatch.' },
  { id: 'autostart', label: 'Install OS auto-start', reason: 'Manual start only by design (wr start); no OS service or scheduled task is ever installed.' },
];

function Operations({ s }: { s: Settings }) {
  const { confirm, notify } = useApp();
  const { busy, run } = useAction();
  const toggleEstop = async () => {
    if (s.host.emergencyStop) {
      const c = await confirm({ title: 'Clear emergency stop?', body: <p>New work may start again (still simulation only).</p>, confirmLabel: 'Clear emergency stop' });
      if (!c.ok) return;
      const r = await run('emergency stop clear', () => api.post<EmergencyStopResult>('/api/system/emergency-stop', { on: false }));
      if (r) notify('Emergency stop cleared.');
      return;
    }
    const c = await confirm({
      title: 'Engage EMERGENCY STOP?',
      body: <p>Blocks every new job claim and every pre-call publish check until cleared. It cannot cancel schedules a platform already accepted (in A1 those are SIMULATED only).</p>,
      confirmLabel: 'Engage emergency stop',
      danger: true,
      reason: 'owner emergency stop',
    });
    if (!c.ok) return;
    const r = await run('emergency stop', () => api.post<EmergencyStopResult>('/api/system/emergency-stop', { on: true, reason: c.reason }));
    if (r) notify(`Emergency stop engaged. Remote schedules still live: ${r.remoteSchedulesStillLive.length} (SIMULATED).`);
  };
  return (
    <>
      <div className="kv">
        <span>Emergency stop</span>
        <span>
          {s.host.emergencyStop ? <StateChip state="EMERGENCY_STOP" testId="ops-estop-state" /> : <span className="chip chip-ok" data-testid="ops-estop-state">off</span>}
        </span>
        <span>System</span>
        <span>{s.host.globalPause ? <span className="chip chip-warn">PAUSED</span> : <span className="chip chip-ok">RUNNING</span>}</span>
      </div>
      <div className="row-actions">
        <button type="button" className={`btn ${s.host.emergencyStop ? '' : 'btn-danger'}`} onClick={toggleEstop} disabled={busy !== null} data-testid="ops-emergency-stop">
          {s.host.emergencyStop ? 'Clear emergency stop' : 'Engage emergency stop (kill switch)'}
        </button>
      </div>
      <h3 className="sub">
        Not available in A1 <Tag tone="warn">DISABLED</Tag>
      </h3>
      <ul className="plain-list future-actions" data-testid="future-actions">
        {FUTURE_ACTIONS.map((a) => (
          <li key={a.id} className="future-action">
            <button type="button" className="btn btn-small" disabled aria-describedby={`future-${a.id}-reason`} data-testid={`future-${a.id}`}>
              {a.label}
            </button>
            <span id={`future-${a.id}-reason`} className="muted small" data-testid={`future-${a.id}-reason`}>
              {a.reason}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function SettingsView() {
  const settings = useResource<Settings>('/api/settings');
  const budget = useResource<BudgetSummary>('/api/budget');
  const audit = useResource<AuditEvent[]>('/api/audit');
  return (
    <div className="view" data-testid="view-settings">
      <h1 className="view-title">Settings / Operations</h1>
      <div className="grid">
        <Section title="Settings" testId="settings">
          <ResourceView res={settings} label="Loading settings…">
            {(s) => (
              <div className="kv">
                <span>Mode</span>
                <strong>{s.mode}</strong>
                <span>Live publishing</span>
                <span>{s.livePublishing ? 'ON' : 'OFF'}</span>
                <span>Live agents</span>
                <span>{s.liveAgents ? 'ON' : 'OFF'}</span>
                <span>Budget</span>
                <span>${s.budgetUsd}</span>
                <span>Workspace</span>
                <span className="mono">{s.workspaceId}</span>
                <span>Data dir</span>
                <span className="mono small break">{s.dataDir}</span>
                <span>Port</span>
                <span className="mono">{s.port}</span>
                <span>Start</span>
                <span>{s.manualStartOnly ? 'manual only' : 'automatic'}</span>
                <span>OS scheduler</span>
                <span>{s.osScheduler}</span>
                <span>Host</span>
                <span>
                  {s.host.activationState} · {s.host.globalPause ? 'paused' : 'running'} · e-stop {s.host.emergencyStop ? 'ON' : 'off'} · <span className="mono small">{s.host.hostId}</span>
                </span>
              </div>
            )}
          </ResourceView>
        </Section>
        <Section title="Operations" testId="operations">
          <ResourceView res={settings} label="Loading operations…">
            {(s) => <Operations s={s} />}
          </ResourceView>
        </Section>
        <Section title="Budget" testId="settings-budget">
          <ResourceView res={budget} label="Loading budget…">
            {(b) => <BudgetBlock budget={b} />}
          </ResourceView>
        </Section>
      </div>
      <Section
        title="Audit log (last 200)"
        testId="audit"
        actions={
          <button type="button" className="btn btn-small" onClick={audit.reload}>
            Refresh
          </button>
        }
      >
        <ResourceView res={audit} label="Loading audit log…" isEmpty={(d) => d.length === 0} emptyText="No audit events yet.">
          {(list) => (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Time</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Target</th>
                    <th>Channel</th>
                    <th>Detail</th>
                    <th>Correlation</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((e) => (
                    <tr key={e.seq}>
                      <td>{e.seq}</td>
                      <td className="small">{fmtTime(e.created_at)}</td>
                      <td className="small">{e.actor}</td>
                      <td className="mono small">{e.action}</td>
                      <td className="mono small break">{e.target}</td>
                      <td className="mono small">{e.channel_id ?? '—'}</td>
                      <td className="small break">{detail(e.detail_json)}</td>
                      <td className="mono small">{e.correlation_id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ResourceView>
      </Section>
    </div>
  );
}
