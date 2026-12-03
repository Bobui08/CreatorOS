import { useEffect, useState } from 'react';
import { api, chPath, seg } from '../api.ts';
import type { Intent, Job, JobDetail } from '../types.ts';
import { HELD_STATES, JOB_STATES } from '../types.ts';
import { ErrorBox, Loading, NeedChannel, ResourceView, Section, StateChip, Tag, fmtTime, short, useAction, useApp, useResource } from '../ui.tsx';

type Action = 'pause' | 'resume' | 'retry' | 'cancel' | 'resolve-permission' | 'mark-manual-done';
// RECONCILE_REQUIRED is not cancellable (R-07): it is resolved by reconcile.
const CANCELLABLE = new Set(['QUEUED', 'RUNNING', 'RETRYABLE', 'WAITING_AGENT', 'WAITING_HUMAN', 'BLOCKED', 'MANUAL_REQUIRED', 'PAUSED']);

/** Owner actions that are legal for a job in its current state (mirrors AppService.jobAction + state machine). */
export function validActions(j: Job, manualPending = false): Action[] {
  const out: Action[] = [];
  if (j.state === 'QUEUED' || j.state === 'RETRYABLE') out.push('pause');
  if (j.state === 'PAUSED') out.push('resume');
  if (j.state === 'BLOCKED' || j.state === 'WAITING_AGENT' || j.state === 'FAILED_FINAL') out.push('retry');
  if (j.state === 'WAITING_HUMAN') out.push('resolve-permission');
  // R-12: offered only while a MANUAL_REQUIRED destination exists for this job's platform (server re-checks the exact intent).
  if (j.kind === 'publish' && manualPending) out.push('mark-manual-done');
  if (CANCELLABLE.has(j.state)) out.push('cancel');
  return out;
}
const LABEL: Record<Action, string> = { pause: 'Pause', resume: 'Resume', retry: 'Retry', cancel: 'Cancel', 'resolve-permission': 'Resolve permission', 'mark-manual-done': 'Mark manual post done' };
const RECONCILABLE = new Set(['RECONCILE_REQUIRED', 'UPLOAD_STARTED', 'UPLOAD_ACCEPTED', 'PROCESSING']);

export function JobsView() {
  const { channelId } = useApp();
  const [stateFilter, setStateFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const q = stateFilter ? `?state=${encodeURIComponent(stateFilter)}` : '';
  const jobs = useResource<Job[]>(channelId ? chPath(channelId, `/jobs${q}`) : null, { pollMs: 3000 });
  const intents = useResource<Intent[]>(channelId ? chPath(channelId, '/intents') : null, { pollMs: 3000 });
  const { busy, run } = useAction();

  useEffect(() => setSelected(null), [channelId]);

  if (!channelId) return <div className="view"><h1 className="view-title">Jobs</h1><NeedChannel /></div>;

  const reconcile = (i: Intent) => run(`reconcile ${i.id}`, () => api.post(chPath(channelId, `/intents/${seg(i.id)}/reconcile`), {}));
  const held = (jobs.data ?? []).filter((j) => HELD_STATES.has(j.state));

  return (
    <div className="view" data-testid="view-jobs">
      <div className="view-head">
        <h1 className="view-title">Jobs</h1>
        <span className="muted small" aria-live="polite">
          auto-refresh 3 s {jobs.loading && <span className="spinner spinner-inline" aria-hidden="true" />}
        </span>
      </div>

      {held.length > 0 && (
        <div className="banner banner-held" data-testid="held-jobs">
          <strong>{held.length} job(s) need attention</strong>
          <ul className="plain-list">
            {held.map((j) => (
              <li key={j.id}>
                <button type="button" className="link" onClick={() => setSelected(j.id)}>
                  {j.kind}
                  {j.destination ? `:${j.destination}` : ''}
                </button>{' '}
                <StateChip state={j.state} /> {j.reason ?? 'no reason recorded'}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Section
        title="Jobs"
        testId="jobs"
        actions={
          <label className="field field-inline">
            <span>State</span>
            <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)} data-testid="job-state-filter">
              <option value="">All</option>
              {JOB_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        }
      >
        <ResourceView res={jobs} label="Loading jobs…" isEmpty={(d) => d.length === 0} emptyText={stateFilter ? `No ${stateFilter} jobs.` : 'No jobs yet. Approve a plan and start a simulated run in Review.'}>
          {(list) => (
            <div className="table-wrap">
              <table className="jobs-table">
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>State</th>
                    <th>Reason</th>
                    <th>Attempts</th>
                    <th>Run</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((j) => (
                    <tr
                      key={j.id}
                      className={`clickable${HELD_STATES.has(j.state) ? ' row-held' : ''}${selected === j.id ? ' row-selected' : ''}`}
                      onClick={() => setSelected(j.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelected(j.id);
                        }
                      }}
                      tabIndex={0}
                      aria-label={`Open job ${j.kind} ${j.destination ?? ''}`}
                      data-testid={`job-row-${j.id}`}
                    >
                      <td>
                        <strong>{j.kind}</strong>
                        {j.destination && <span className="muted">:{j.destination}</span>}
                        <div className="mono muted small">{short(j.id, 20)}</div>
                      </td>
                      <td>
                        <StateChip state={j.state} testId={`job-state-${j.id}`} />
                      </td>
                      <td className={`small${HELD_STATES.has(j.state) ? ' reason-held' : ''}`}>{j.reason ?? '—'}</td>
                      <td>
                        {j.attempts}/{j.maxAttempts}
                      </td>
                      <td className="mono small">{short(j.runId, 14)}</td>
                      <td className="small">{fmtTime(j.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ResourceView>
      </Section>

      <Section title={<>Publish intents <Tag tone="warn">SIMULATED</Tag></>} testId="intents">
        <ResourceView res={intents} label="Loading intents…" isEmpty={(d) => d.length === 0} emptyText="No publish intents yet.">
          {(list) => (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Destination</th>
                    <th>State</th>
                    <th>Reason</th>
                    <th>Slot</th>
                    <th>Remote</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list.map((i) => (
                    <tr key={i.id} className={HELD_STATES.has(i.state) ? 'row-held' : ''} data-testid={`intent-row-${i.id}`}>
                      <td>
                        {i.destination} <Tag tone="warn">SIM</Tag>
                        <div className="mono muted small">{short(i.id, 20)}</div>
                      </td>
                      <td>
                        <StateChip state={i.state} testId={`intent-state-${i.id}`} />
                      </td>
                      <td className="small">{i.reason ?? '—'}</td>
                      <td className="mono small">{i.slotId}</td>
                      <td className="small">
                        {i.remoteId ? <span className="mono">{short(i.remoteId, 16)}</span> : '—'}
                        {i.remoteScheduledFor && <div>{fmtTime(i.remoteScheduledFor)}</div>}
                      </td>
                      <td>
                        {RECONCILABLE.has(i.state) && (
                          <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => reconcile(i)} data-testid={`reconcile-${i.id}`}>
                            Reconcile
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ResourceView>
      </Section>

      {selected && <JobDrawer channelId={channelId} jobId={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function JobDrawer({ channelId, jobId, onClose }: { channelId: string; jobId: string; onClose: () => void }) {
  const { confirm, notify } = useApp();
  const res = useResource<JobDetail>(chPath(channelId, `/jobs/${seg(jobId)}`), { pollMs: 3000 });
  const drawerIntents = useResource<Intent[]>(chPath(channelId, '/intents'), { pollMs: 3000 });
  const { busy, run } = useAction();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const act = async (j: Job, a: Action) => {
    if (a === 'cancel') {
      const c = await confirm({ title: `Cancel ${j.kind}${j.destination ? `:${j.destination}` : ''}?`, body: <p>Cancelled jobs cannot be resumed.</p>, confirmLabel: 'Cancel job', danger: true });
      if (!c.ok) return;
    }
    if (a === 'mark-manual-done') {
      const c = await confirm({ title: 'Confirm manual TikTok post?', body: <p>Only confirm if you posted it yourself (this is recorded as owner evidence). In A1 this is a SIMULATED destination.</p>, confirmLabel: 'Mark manual post done' });
      if (!c.ok) return;
    }
    const r = await run(`job ${a}`, () => api.post<Job>(chPath(channelId, `/jobs/${seg(j.id)}/${a}`), {}));
    if (r) {
      notify(`Job ${r.kind}: ${a} → ${r.state}`);
      res.reload();
    }
  };

  return (
    <div className="drawer-backdrop" onClick={onClose} role="presentation">
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Job detail" onClick={(e) => e.stopPropagation()} data-testid="job-drawer">
        <header className="drawer-head">
          <h2>Job detail</h2>
          <button type="button" className="btn btn-small" onClick={onClose} data-testid="job-drawer-close">
            Close
          </button>
        </header>
        {res.error && <ErrorBox error={res.error} onRetry={res.reload} />}
        {!res.data ? (
          !res.error && <Loading />
        ) : (
          <JobDetailBody d={res.data} busy={busy !== null} manualPending={!!drawerIntents.data?.some((i) => i.destination === res.data!.job.destination && i.state === 'MANUAL_REQUIRED')} onAction={(a) => act(res.data!.job, a)} />
        )}
      </aside>
    </div>
  );
}

function JobDetailBody({ d, busy, manualPending, onAction }: { d: JobDetail; busy: boolean; manualPending: boolean; onAction: (a: Action) => void }) {
  const j = d.job;
  const actions = validActions(j, manualPending);
  return (
    <div className="drawer-body">
      <div className="drawer-title">
        <strong>{j.kind}</strong>
        {j.destination && <span className="muted">:{j.destination}</span>} <StateChip state={j.state} testId="drawer-job-state" />
      </div>
      {HELD_STATES.has(j.state) && (
        <div className="banner banner-held" data-testid="drawer-held-reason">
          <strong>{j.state}</strong>: {j.reason ?? 'no reason recorded'}
        </div>
      )}
      <div className="row-actions">
        {actions.length === 0 ? (
          <span className="muted small">No owner actions for state {j.state}.</span>
        ) : (
          actions.map((a) => (
            <button key={a} type="button" className={`btn ${a === 'cancel' ? 'btn-danger' : 'btn-primary'}`} disabled={busy} onClick={() => onAction(a)} data-testid={`job-action-${a}`}>
              {LABEL[a]}
            </button>
          ))
        )}
      </div>
      <div className="kv">
        <span>Id</span>
        <span className="mono break">{j.id}</span>
        <span>Run</span>
        <span className="mono break">{j.runId}</span>
        <span>Reason</span>
        <span>{j.reason ?? '—'}</span>
        <span>Attempts</span>
        <span>
          {j.attempts}/{j.maxAttempts} · fence {j.fence}
        </span>
        <span>Lease</span>
        <span>{j.leaseOwner ? `${j.leaseOwner} until ${fmtTime(j.leaseExpiresAt)}` : '—'}</span>
        <span>Next run</span>
        <span>{fmtTime(j.nextRunAt)}</span>
        <span>Depends on</span>
        <span className="mono small break">{j.dependsOn.length ? j.dependsOn.join(', ') : '—'}</span>
        <span>Updated</span>
        <span>{fmtTime(j.updatedAt)}</span>
      </div>

      <h3 className="sub">Attempts ({d.attempts.length})</h3>
      {d.attempts.length === 0 ? (
        <p className="muted">None yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fence</th>
                <th>Worker</th>
                <th>Outcome</th>
                <th>Detail</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {d.attempts.map((a) => (
                <tr key={a.fence}>
                  <td>{a.fence}</td>
                  <td className="mono small">{a.worker}</td>
                  <td>{a.outcome ?? '…'}</td>
                  <td className="small">{a.detail ?? '—'}</td>
                  <td className="small">{fmtTime(a.started_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="sub">
        Agent attempts ({d.agentAttempts.length}) <Tag tone="warn">FIXTURE providers</Tag>
      </h3>
      {d.agentAttempts.length === 0 ? (
        <p className="muted">None (only research/script use agents).</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Provider</th>
                <th>Outcome</th>
                <th>Error class</th>
                <th>Exit</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {d.agentAttempts.map((a) => (
                <tr key={a.seq}>
                  <td>{a.seq}</td>
                  <td>{a.provider}</td>
                  <td>{a.outcome ?? '…'}</td>
                  <td>{a.error_class ? <span className="chip chip-warn">{a.error_class}</span> : '—'}</td>
                  <td>{a.exit_code ?? '—'}</td>
                  <td className="small">{fmtTime(a.started_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="sub">Checkpoint</h3>
      {!d.checkpoint ? (
        <p className="muted">None.</p>
      ) : (
        <div className="kv">
          <span>Task</span>
          <span className="mono break">{d.checkpoint.task_id}</span>
          <span>Phase</span>
          <span>{d.checkpoint.phase}</span>
          <span>Terminal</span>
          <span>
            {d.checkpoint.terminal_status ?? '—'}
            {d.checkpoint.terminal_reason ? ` (${d.checkpoint.terminal_reason})` : ''}
          </span>
          <span>Digest</span>
          <span className="mono small break">{short(d.checkpoint.task_digest, 24)}</span>
          <span>Updated</span>
          <span>{fmtTime(d.checkpoint.updated_at)}</span>
        </div>
      )}
    </div>
  );
}
